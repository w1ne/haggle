"""Haggle's voice on WhatsApp calls, built on Pipecat.

Meta sends the caller's WebRTC offer to the main server, which forwards it here. Pipecat's
WhatsApp transport answers the call and runs one pipeline per caller: WhatsApp audio <-> Gemini Live.
What the agent says and what its tools do stay in the main server (one memory for chat and voice):
this service asks it for the caller's brief and passes every tool call back to it.
"""

import asyncio
import os

import aiohttp
from aiohttp import web
from google.genai.types import HttpOptions
from loguru import logger
from pipecat.adapters.schemas.function_schema import FunctionSchema
from pipecat.adapters.schemas.tools_schema import ToolsSchema
from pipecat.frames.frames import LLMRunFrame
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.runner import PipelineRunner
from pipecat.pipeline.task import PipelineTask
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import LLMContextAggregatorPair
from pipecat.services.google.gemini_live.llm import GeminiLiveLLMService
from pipecat.services.llm_service import FunctionCallParams
from pipecat.transports.base_transport import TransportParams
from pipecat.transports.smallwebrtc.transport import SmallWebRTCTransport
from aiortc import RTCSessionDescription
from pipecat.transports.smallwebrtc.connection import SmallWebRTCConnection
from pipecat.transports.whatsapp.api import WhatsAppApi, WhatsAppWebhookRequest
from pipecat.transports.whatsapp.client import WhatsAppClient

SERVER = os.environ.get("SERVER_URL", "http://127.0.0.1:8787")
SECRET = {"x-voice-secret": os.environ["VOICE_SECRET"]}


class Gemini(GeminiLiveLLMService):
    # Pipecat 1.17 only knows the 3.x live models' way of starting a turn; newer ones need it too.
    @property
    def _is_gemini_3(self) -> bool:
        v = self._gemini_version
        return v is not None and v[0] >= 3


async def talk(connection, caller: str, http: aiohttp.ClientSession, brief: dict | None = None):
    """One call. A caller's brief comes from the server; a call we placed brings its own."""
    ref = (brief or {}).get("ref")
    if brief is None:
        async with http.get(f"{SERVER}/voice/brief", params={"from": caller}, headers=SECRET) as r:
            brief = await r.json()

    llm = Gemini(
        api_key=os.environ["GEMINI_API_KEY"],
        system_instruction=brief["instructions"],
        tools=ToolsSchema(
            standard_tools=[
                FunctionSchema(
                    name=t["name"],
                    description=t["description"],
                    properties=t["parameters"].get("properties", {}),
                    required=t["parameters"].get("required", []),
                )
                for t in brief["tools"]
            ]
        ),
        settings=GeminiLiveLLMService.Settings(model=os.environ.get("GEMINI_MODEL", "gemini-4-live"), language=brief["language"]),
        http_options=HttpOptions(api_version="v1beta"),
    )
    transport = SmallWebRTCTransport(
        webrtc_connection=connection,
        params=TransportParams(audio_in_enabled=True, audio_out_enabled=True),
    )
    context = LLMContext([{"role": "user", "content": "The call has just been answered. Start speaking now."}])
    pair = LLMContextAggregatorPair(context)
    task = PipelineTask(Pipeline([transport.input(), pair.user(), llm, transport.output(), pair.assistant()]))

    async def tool(p: FunctionCallParams):
        body = {"from": caller, "name": p.function_name, "args": dict(p.arguments or {}), "ref": ref}
        async with http.post(f"{SERVER}/voice/tool", json=body, headers=SECRET) as r:
            out = await r.json()
        await p.result_callback(out)
        if out.get("hangup"):  # the goodbye was said: let it play out, then end the call
            await asyncio.sleep(6)
            await connection.disconnect()

    for t in brief["tools"]:
        llm.register_function(t["name"], tool)

    @transport.event_handler("on_client_connected")
    async def connected(_transport, _client):
        logger.info(f"WhatsApp call connected: {caller[:5]}…")
        await task.queue_frames([LLMRunFrame()])

    @transport.event_handler("on_client_disconnected")
    async def disconnected(_transport, _client):
        await task.cancel()

    await PipelineRunner(handle_sigint=False).run(task)


async def main():
    http = aiohttp.ClientSession()
    whatsapp = WhatsAppClient(
        whatsapp_token=os.environ["META_TOKEN"],
        phone_number_id=os.environ["META_PHONE_ID"],
        session=http,
    )
    calls: set[asyncio.Task] = set()

    def start(connection, number, brief=None):
        t = asyncio.create_task(talk(connection, number, http, brief))
        calls.add(t)
        t.add_done_callback(calls.discard)

    async def on_call(connection, call):
        start(connection, call.from_ or "")

    # Calls we place. Meta takes our WebRTC offer, rings the person, and posts their answer to the webhook.
    ringing: dict[str, tuple[SmallWebRTCConnection, dict]] = {}
    graph = f"{WhatsAppApi.BASE_URL}{os.environ['META_PHONE_ID']}/calls"
    auth = {"Authorization": f"Bearer {os.environ['META_TOKEN']}"}

    async def failed(brief: dict, reason: str):
        body = {"from": brief["to"], "name": "call_failed", "args": {"reason": reason}, "ref": brief["ref"]}
        async with http.post(f"{SERVER}/voice/tool", json=body, headers=SECRET):
            pass

    async def dial(req: web.Request):
        if req.headers.get("x-voice-secret") != SECRET["x-voice-secret"]:
            return web.json_response({}, status=401)
        brief = await req.json()
        connection = SmallWebRTCConnection(whatsapp._ice_servers)
        connection.pc.addTransceiver("audio", direction="sendrecv")
        await connection.pc.setLocalDescription(await connection.pc.createOffer())
        offer = whatsapp._filter_sdp_for_whatsapp(connection.pc.localDescription.sdp)
        body = {"messaging_product": "whatsapp", "to": brief["to"], "action": "connect", "session": {"sdp_type": "offer", "sdp": offer}}
        async with http.post(graph, json=body, headers=auth) as r:
            out = await r.json()
        if "calls" not in out:
            await connection.disconnect()
            return web.json_response(out, status=502)
        ringing[out["calls"][0]["id"]] = (connection, brief)
        return web.json_response({"ok": True})

    async def ours(body: dict) -> bool:
        """Handle webhook events of calls we placed. True if this webhook was about one."""
        mine = False
        for entry in body.get("entry", []):
            for change in entry.get("changes", []):
                for call in change.get("value", {}).get("calls", []):
                    if call.get("id") not in ringing:
                        continue
                    mine = True
                    connection, brief = ringing[call["id"]]
                    if call.get("event") == "connect":
                        await connection.pc.setRemoteDescription(RTCSessionDescription(sdp=call["session"]["sdp"], type="answer"))
                        brief["answered"] = True
                        whatsapp._ongoing_calls_map[call["id"]] = connection
                        start(connection, brief["to"], brief)
                    elif call.get("event") == "terminate":
                        del ringing[call["id"]]
                        whatsapp._ongoing_calls_map.pop(call["id"], None)
                        await connection.disconnect()
                        if not brief.get("answered"):
                            await failed(brief, "they did not pick up")
        return mine

    async def webhook(req: web.Request):
        # Already checked as coming from Meta by the main server; only it may post here.
        if req.headers.get("x-voice-secret") != SECRET["x-voice-secret"]:
            return web.json_response({}, status=401)
        try:
            body = await req.json()
            if not await ours(body):
                await whatsapp.handle_webhook_request(WhatsAppWebhookRequest(**body), on_call)
        except Exception as e:
            logger.error(f"call webhook: {e}")
            return web.json_response({"error": str(e)}, status=500)
        return web.json_response({"ok": True})

    app = web.Application()
    app.router.add_post("/call", webhook)
    app.router.add_post("/dial", dial)
    runner = web.AppRunner(app)
    await runner.setup()
    port = int(os.environ.get("AGENT_PORT", "8788"))
    await web.TCPSite(runner, "127.0.0.1", port).start()
    logger.info(f"voice agent on :{port}")
    await asyncio.Event().wait()


if __name__ == "__main__":
    asyncio.run(main())
