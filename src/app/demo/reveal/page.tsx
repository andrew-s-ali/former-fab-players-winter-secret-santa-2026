import Link from "next/link";
import { DemoBadge } from "@/components/DemoBadge";
import { RevealRing } from "@/components/RevealRing";
import { pickSecretCards, visibleShortlist } from "@/lib/card-pool";
import {
  readDemoEvent,
  readDemoSelections,
  readDemoWorkspace,
  stableRandom,
} from "@/lib/demo";
import { pickId } from "@/lib/pairing";
import { findById, isRevealed } from "@/lib/participants";
import { buildRing } from "@/lib/ring";

export const metadata = {
  title: "Demo reveal",
  robots: { index: false, follow: false },
};

export default function DemoRevealPage() {
  const event = readDemoEvent();

  // Unlike the real page this explains itself rather than 404ing: on a demo,
  // a dead end teaches nothing.
  if (!isRevealed(event)) {
    return (
      <main className="mx-auto max-w-2xl space-y-4 p-8">
        <DemoBadge />
        <h1 className="text-2xl font-semibold">Reveal day is locked</h1>
        <p className="opacity-70">
          The real page 404s in this state. Re-seed with{" "}
          <code>npm run seed:demo -- --revealed</code> to see the ring.
        </p>
      </main>
    );
  }

  const ring = buildRing(event.participants);
  const selections = readDemoSelections();

  /*
    The same shortlist the demo's own private pages draw, so the cards under
    the ring are the cards those links show. No database here: the demo routes
    cannot reach one, which is their isolation guarantee.
  */
  const builds = ring.steps.map((step) => {
    const giver = event.participants.find((p) => p.name === step.from);
    const recipient = giver ? findById(event, giver.recipientId) : undefined;
    if (!giver || !recipient) {
      return null;
    }
    const drawn = pickSecretCards(selections, recipient, stableRandom(giver.token));
    if (!drawn) {
      return null;
    }
    const cards = visibleShortlist(drawn, null);
    const { decklistUrl } = readDemoWorkspace(giver.id);
    // Invented, so the demo shows both states: every other builder has decided,
    // and so has anybody with a decklist saved, since a list is a decision.
    const decided =
      event.participants.indexOf(giver) % 2 === 0 || decklistUrl !== null;
    return {
      cards,
      builtPickId: decided ? pickId(cards[0]) : null,
      decklistUrl,
    };
  });

  return (
    <main className="mx-auto w-full max-w-7xl space-y-3 p-6">
      <DemoBadge />
      <h1 className="text-3xl font-semibold">Who had who</h1>
      <RevealRing builds={builds} ring={ring} />
      <Link className="underline" href="/demo">
        ← Back to the demo links
      </Link>
    </main>
  );
}
