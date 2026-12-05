import Talk from "../talk";

// Talk to Pariti by voice in the browser (Gemini Live), or have it ring your phone.
export const metadata = { title: "Talk to Pariti" };

export default function TalkPage() {
  return (
    <main className="page py-16">
      <h1 className="title">Talk to Pariti</h1>
      <p className="text-muted">
        Tell Pariti about a bill or contract. It asks a few questions, then you send the bill on WhatsApp and it gets to work. Give it your WhatsApp number in the call and it remembers the conversation there.
      </p>
      <a className="btn-quiet" href="/wa">
        Chat on WhatsApp instead
      </a>
      <Talk />
    </main>
  );
}
