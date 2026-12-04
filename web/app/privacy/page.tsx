export const metadata = { title: "Privacy · Haggle" };

export default function Privacy() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 leading-relaxed text-zinc-300">
      <h1 className="text-3xl font-semibold text-white">Privacy</h1>
      <p className="mt-6">
        Haggle is a hackathon project by team Anveon. It checks contracts and quotes you send it and helps you
        negotiate them.
      </p>
      <h2 className="mt-8 text-xl font-medium text-white">What we handle</h2>
      <p className="mt-3">
        The documents, messages and voice you send to Haggle on this site, on WhatsApp or by phone, and the phone
        number you write or call from. We use them only to answer you.
      </p>
      <h2 className="mt-8 text-xl font-medium text-white">Who processes it</h2>
      <p className="mt-3">
        Documents and messages are processed by Anthropic (Claude). Voice is processed by Google (Gemini). WhatsApp
        messages pass through Meta, and phone calls through Twilio. The site runs on Cloudflare.
      </p>
      <h2 className="mt-8 text-xl font-medium text-white">How long we keep it</h2>
      <p className="mt-3">
        Conversations are held in memory while the agent is running and are not written to a database. Results on
        this site are saved only in your own browser. Our providers may keep their own logs under their terms.
      </p>
      <h2 className="mt-8 text-xl font-medium text-white">Your choices</h2>
      <p className="mt-3">
        Send “reset” on WhatsApp to clear your conversation. Do not send documents with details you are not
        allowed to share. Haggle gives information, not legal advice.
      </p>
      <h2 className="mt-8 text-xl font-medium text-white">Contact</h2>
      <p className="mt-3">
        Open an issue at{" "}
        <a className="underline" href="https://github.com/w1ne/haggle">
          github.com/w1ne/haggle
        </a>
        .
      </p>
    </main>
  );
}
