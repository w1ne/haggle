import Talk from "../talk";

// Talk to Pariti by voice in the browser (Gemini Live), or have it ring your phone.
export const metadata = { title: "Talk to Pariti" };

export default function TalkPage() {
  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "48px 20px" }}>
      <h1 style={{ fontSize: 32, fontWeight: 600, marginBottom: 8 }}>Talk to Pariti</h1>
      <p style={{ opacity: 0.75, marginBottom: 24 }}>
        Tell Pariti about a bill or contract. It asks a few questions, then you send the bill on WhatsApp and it gets to work.
      </p>
      <Talk />
    </main>
  );
}
