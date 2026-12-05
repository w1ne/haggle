// Shown on /app to anyone who has no dashboard yet: the account is the WhatsApp number,
// and Pariti sends the sign-in link there.
export function WhatsappFirst() {
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-6 py-16 text-zinc-300">
      <h1 className="text-3xl font-semibold text-white">Your Pariti lives in WhatsApp</h1>
      <p>Your WhatsApp number is your account. Message Pariti and say <span className="font-mono text-white">dashboard</span>, and it sends you a link that signs you in here.</p>
      <a className="inline-block rounded-xl bg-lime-300 px-5 py-3 font-medium text-black" href={`/wa?text=${encodeURIComponent("dashboard")}`}>
        Chat with Pariti on WhatsApp
      </a>
    </main>
  );
}
