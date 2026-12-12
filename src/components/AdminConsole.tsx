"use client";

import { useState, useTransition } from "react";
import {
  nudgeAction,
  setRevealAction,
  updateParticipantAction,
  type ActionResult,
} from "@/app/admin/actions";
import { PickCards, PickName } from "@/components/PickCards";
import type {
  EventSummary,
  ExchangeVote,
  ParticipantPool,
  SignupRoster,
} from "@/lib/admin";
import { DiscordError, parseDiscordRef, willPing } from "@/lib/discord";
import { eventTitle } from "@/lib/event";
import { formatEventDate } from "@/lib/launch";
import type { NudgeStatus } from "@/lib/nudge";
import { pickId, type CommanderPick } from "@/lib/pairing";
import { COLOR_CHOICES } from "@/lib/signup";

/**
 * A Bcc'd mail to the people who still owe picks, and nobody else.
 *
 * Built from the roster rather than from the nudge status because the status
 * carries names and the addresses live on the summary; a redacted participant
 * has no address and simply drops out.
 */
function mailtoStragglers(summary: EventSummary, nudge: NudgeStatus): string {
  const owing = new Set(nudge.outstanding.map((entry) => entry.name));
  const addresses = summary.participants
    .filter((p) => owing.has(p.name) && p.email !== "")
    .map((p) => encodeURIComponent(p.email));
  const subject = encodeURIComponent(`${eventTitle()}: your commander picks`);
  const body = encodeURIComponent(
    "Quick nudge — the exchange can't start until everyone has picked one " +
      "commander for every other player. Your private link is the one you " +
      "were emailed."
  );
  return `mailto:?bcc=${addresses.join(",")}&subject=${subject}&body=${body}`;
}

/**
 * Whether this person can actually be pinged.
 *
 * Shown wherever a participant is listed, because the difference is invisible
 * otherwise and matters exactly once — when the nudge goes out and half the
 * group never sees it. "Handle only" is not a warning; plenty of people will
 * never hand over an id, and the message falls back to their name.
 */
function DiscordHint({ raw }: { raw: string }) {
  const { tone, text } = discordHint(raw);
  const className =
    tone === "good"
      ? "text-emerald-400/90"
      : tone === "warn"
        ? "text-amber-400"
        : "opacity-70";
  return (
    <span className={`block text-xs ${className}`} role={tone === "warn" ? "alert" : undefined}>
      {text}
    </span>
  );
}

function DiscordTag({ discord }: { discord: string | null }) {
  if (!discord) {
    return <span className="block text-xs opacity-50">no Discord set</span>;
  }
  return willPing(discord) ? (
    <span className="block text-xs text-emerald-400/90">
      Discord {discord} — will ping
    </span>
  ) : (
    <span className="block text-xs opacity-70">
      Discord @{discord} — handle only, will not ping
    </span>
  );
}

/**
 * What the organiser has typed into the Discord box, judged as they type.
 *
 * A static "use the numeric id" note is easy to skim past, and the mistake it
 * warns about is invisible afterwards: a handle saves cleanly, looks right in
 * the roster, and simply fails to notify anybody on the day it matters. This
 * says which of the two you have while you can still change it.
 */
function discordHint(raw: string): { tone: "help" | "good" | "warn"; text: string } {
  const value = raw.trim();
  if (value === "") {
    return {
      tone: "help",
      text:
        "Paste the numeric user id — that is the only form that pings. In " +
        "Discord: Settings > Advanced > Developer Mode on, then right-click " +
        "the person > Copy User ID. Looks like 185432109876543210.",
    };
  }
  if (value.toLowerCase() === "none") {
    return { tone: "help", text: "Clears their Discord — the nudge will use their name." };
  }
  try {
    const ref = parseDiscordRef(value);
    return ref.kind === "id"
      ? { tone: "good", text: `User id ${ref.id} — this will ping them.` }
      : {
          tone: "warn",
          text:
            `"${ref.name}" is a handle, not an id. It saves and shows in the ` +
            "roster, but Discord will not notify them. For a real ping use " +
            "Developer Mode > right-click > Copy User ID.",
        };
  } catch (error) {
    return {
      tone: "warn",
      text: error instanceof DiscordError ? error.message : "That is not a Discord id or handle.",
    };
  }
}

/**
 * One half of a pool: a list of names, or the cards themselves.
 *
 * `from` is who chose it, and is absent for somebody's own two.
 */
function PoolOptions({
  options,
  showArt,
}: {
  options: { pick: CommanderPick; from?: string | null }[];
  showArt: boolean;
}) {
  return (
    <ul
      className={
        showArt
          ? "mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6"
          : "mt-1 space-y-1"
      }
    >
      {options.map(({ pick, from }) => (
        <li
          className={showArt ? "space-y-1" : undefined}
          key={`${from ?? "own"}-${pickId(pick)}`}
        >
          {showArt ? <PickCards loading="lazy" pick={pick} /> : null}
          <span className={showArt ? "block text-xs" : undefined}>
            <PickName pick={pick} />
          </span>
          {from ? (
            <span className={showArt ? "block text-xs opacity-60" : "opacity-60"}>
              {showArt ? "" : " — "}from {from}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

const FIELD_CLASS =
  "w-full rounded-lg border border-slate-300/40 bg-transparent px-3 py-2 text-sm";

/**
 * The organiser's controls.
 *
 * Deliberately does not offer the draw. Re-running it reshuffles everyone and
 * invalidates every link already sent, and unlike the other two actions there
 * is no undo — so it stays on the CLI, where running it takes intent rather
 * than a stray click. Everything here is reversible.
 *
 * The summary it renders carries no tokens and no assignments; see
 * `summarizeEvent`. The pools do not either — everybody picks for everybody,
 * so knowing who contributed what says nothing about who was assigned whom.
 *
 * It does show email addresses and every pool, including the organiser's own
 * if they are playing. That is deliberate: this page is behind Identity and
 * exists to let one person see the whole event. Looking at your own pool spoils
 * your own shortlist, and nothing here stops you.
 */
export function AdminConsole({
  summary,
  pools,
  poolsError,
  nudge = null,
  exchangeVote = null,
  roster = null,
  signupsError = null,
}: {
  summary: EventSummary;
  pools: ParticipantPool[];
  poolsError: string | null;
  /** Null when there is no draw yet, or the selections could not be read. */
  nudge?: NudgeStatus | null;
  /** The exchange-date vote. Null before a draw has run. */
  exchangeVote?: ExchangeVote | null;
  /** Who has signed up, before any draw exists. Null if unreadable. */
  roster?: SignupRoster | null;
  signupsError?: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [confirmingReveal, setConfirmingReveal] = useState(false);
  const [discordDraft, setDiscordDraft] = useState("");
  const [showPoolArt, setShowPoolArt] = useState(false);

  function dispatch(work: () => Promise<ActionResult>) {
    startTransition(async () => {
      setResult(await work());
    });
  }

  const revealed = summary.revealedAt !== null;

  return (
    <div className="space-y-8">
      {result ? (
        <p
          className={`rounded-xl border px-4 py-3 text-sm ${
            result.ok ? "border-emerald-500/40" : "border-red-500/40"
          }`}
          role="status"
        >
          {result.ok ? result.message : result.error}
        </p>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Reveal day</h2>
        <p className="text-sm opacity-80">
          {revealed
            ? `/reveal has been public since ${summary.revealedAt}.`
            : "/reveal is locked and currently 404s."}
        </p>

        {revealed ? (
          <button
            className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800"
            disabled={pending}
            onClick={() => dispatch(() => setRevealAction(true))}
            type="button"
          >
            Lock it again
          </button>
        ) : confirmingReveal ? (
          // Two steps on purpose: unlocking publishes every assignment at a
          // public URL, and there is no taking that back once people have
          // looked.
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm">
              This publishes the whole ring publicly. Sure?
            </span>
            <button
              className="rounded-lg border border-red-500/50 px-4 py-2 text-sm font-medium disabled:opacity-50"
              disabled={pending}
              onClick={() => dispatch(() => setRevealAction(false))}
              type="button"
            >
              Yes, unlock /reveal
            </button>
            <button
              className="text-sm underline"
              onClick={() => setConfirmingReveal(false)}
              type="button"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800"
            disabled={pending || summary.participantCount === 0}
            onClick={() => setConfirmingReveal(true)}
            type="button"
          >
            Unlock /reveal
          </button>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">
          Sign-ups so far ({roster ? roster.entries.length : "—"})
        </h2>
        <p className="text-sm opacity-80">
          Straight from the sign-up form, before any draw. These become
          participants when you run <code>npm run draw</code>; until then the
          list below stays empty.
        </p>

        {signupsError ? (
          <p className="rounded-xl border border-amber-500/40 px-4 py-3 text-sm">
            The sign-ups could not be read ({signupsError}). Everything else on
            this page still works.
          </p>
        ) : null}

        {roster?.problem ? (
          <p
            className="rounded-xl border border-red-500/50 px-4 py-3 text-sm"
            role="alert"
          >
            <strong>This will stop the draw.</strong> {roster.problem}
          </p>
        ) : null}

        {roster && roster.entries.length === 0 ? (
          <p className="text-sm opacity-80">Nobody has signed up yet.</p>
        ) : null}

        {roster && roster.entries.length > 0 ? (
          <>
            <ul className="divide-y divide-slate-300/20 text-sm">
              {roster.entries.map((person) => (
                <li className="py-2" key={`${person.name}-${person.submittedAt}`}>
                  <strong>{person.name}</strong>{" "}
                  <a className="underline opacity-80" href={`mailto:${person.email}`}>
                    {person.email}
                  </a>
                  {person.updated ? (
                    <span className="ml-2 text-xs opacity-70">
                      updated — this is their latest
                    </span>
                  ) : null}
                  <span className="block opacity-70">
                    {person.cards.join(" · ")}
                  </span>
                  <span className="block text-xs opacity-60">
                    avoids {person.colorVeto ?? "no colour"}
                    {person.themeVeto ? `, not ${person.themeVeto}` : ""}
                    {person.themeWish ? `, would like ${person.themeWish}` : ""}
                    {person.exchangeRanking
                      ? ` · dates: ${person.exchangeRanking
                          .map((date) => formatEventDate(date))
                          .join(" > ")}`
                      : " · did not rank the dates"}
                  </span>
                </li>
              ))}
            </ul>
            {roster.submissionCount > roster.entries.length ? (
              <p className="text-xs opacity-70">
                {roster.submissionCount} submissions in total —{" "}
                {roster.submissionCount - roster.entries.length} superseded by
                somebody re-submitting to change their answers.
              </p>
            ) : null}
          </>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">
          Participants ({summary.participantCount})
        </h2>

        {summary.participantCount === 0 ? (
          <p className="text-sm opacity-80">
            No draw yet. Run <code>npm run draw</code> from the CLI.
          </p>
        ) : (
          <ul className="divide-y divide-slate-300/20 text-sm">
            {summary.participants.map((p) => (
              <li className="py-2" key={p.name}>
                <strong>{p.name}</strong>{" "}
                {p.email ? (
                  <a className="underline opacity-80" href={`mailto:${p.email}`}>
                    {p.email}
                  </a>
                ) : (
                  // Blanked by `npm run forget -- <name> --redact`. Saying so
                  // beats a mailto: link to nowhere, and beats leaving the
                  // organiser to wonder whether the address was ever collected.
                  <span className="opacity-60">address erased at their request</span>
                )}
                <span className="block opacity-70">
                  avoids {p.colorVeto ?? "no colour"}
                  {p.themeVeto ? `, not ${p.themeVeto}` : ""}
                  {p.themeWish ? `, would like ${p.themeWish}` : ""}
                </span>
                <DiscordTag discord={p.discord} />
              </li>
            ))}
          </ul>
        )}

        {summary.participantCount > 0 ? (
          <p className="text-xs opacity-70">
            <a
              className="underline"
              href={`mailto:?bcc=${summary.participants
                .filter((p) => p.email !== "")
                .map((p) => encodeURIComponent(p.email))
                .join(",")}`}
            >
              Open a blank email to everyone
            </a>{" "}
            — addresses go in Bcc, so nobody sees the others. Private links are
            per-person and must still be sent individually.
          </p>
        ) : null}
      </section>

      {nudge && nudge.participantCount > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-medium">Who to chase</h2>
          <p className="text-sm opacity-80">
            {nudge.picksIn} of {nudge.picksRequired} picks are in. The pools
            below show the same shortfall per <em>pool</em>, which is the wrong
            way round for chasing anybody — one slow person appears under every
            other participant. This counts per person.
          </p>

          {nudge.complete ? (
            <p className="rounded-xl border border-emerald-500/40 px-4 py-3 text-sm">
              Everybody has picked. Nothing to chase, and the exchange is
              unlocked.
            </p>
          ) : (
            <>
              <ul className="divide-y divide-slate-300/20 text-sm">
                {nudge.outstanding.map((entry) => (
                  <li
                    className="flex flex-wrap items-baseline justify-between gap-x-3 py-2"
                    key={entry.name}
                  >
                    <span>
                      <strong>{entry.name}</strong>{" "}
                      <DiscordTag discord={entry.discord} />
                    </span>
                    <span className="opacity-70">
                      {entry.owed} pick{entry.owed === 1 ? "" : "s"} to go
                    </span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center gap-4">
                <button
                  className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800"
                  disabled={pending}
                  onClick={() => dispatch(() => nudgeAction())}
                  type="button"
                >
                  {pending ? "Posting…" : "Post a nudge to Discord"}
                </button>
                {/*
                  The mail fallback, for a group that does not use Discord or a
                  webhook that is not configured yet. Bcc, so nobody sees the
                  others, and only the people who still owe picks.
                */}
                <a
                  className="text-sm underline"
                  href={mailtoStragglers(summary, nudge)}
                >
                  Or email just these people
                </a>
              </div>
            </>
          )}
        </section>
      ) : null}

      {exchangeVote && exchangeVote.tallies.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-medium">Exchange date</h2>
          <p className="text-sm opacity-80">
            {exchangeVote.answered} of {summary.participantCount} ranked the
            dates.{" "}
            {exchangeVote.winner
              ? `${formatEventDate(exchangeVote.winner)} is ahead.`
              : "No date is clearly ahead."}{" "}
            Set <code>EXCHANGE_AT</code> in <code>src/lib/event.ts</code> to
            lock it in and switch the home page countdown.
          </p>

          <table className="w-full text-sm">
            <thead>
              <tr className="text-left opacity-60">
                <th className="py-1 font-medium">Date</th>
                <th className="py-1 text-right font-medium">1st choices</th>
                <th className="py-1 text-right font-medium">Points</th>
                <th className="py-1 text-right font-medium">Avg. rank</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300/20">
              {exchangeVote.tallies.map((tally) => (
                <tr key={tally.date}>
                  <td className="py-2">
                    {formatEventDate(tally.date)}
                    {tally.date === exchangeVote.winner ? (
                      <span className="ml-2 text-xs text-emerald-400/90">ahead</span>
                    ) : null}
                  </td>
                  <td className="py-2 text-right">{tally.firsts}</td>
                  <td className="py-2 text-right">{tally.points}</td>
                  <td className="py-2 text-right">
                    {tally.averageRank === null
                      ? "—"
                      : tally.averageRank.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className="text-xs opacity-70">
            Points are 3 for a first place, 2 for a second, 1 for a third. It is
            shown next to first choices because the two can disagree: a date
            nobody loves but everybody can make will beat one that half the
            group ranks first and half ranks last. Which you want is a
            judgement, so both are here.
          </p>

          {exchangeVote.unanswered.length > 0 ? (
            <p className="text-xs opacity-70">
              Did not rank: {exchangeVote.unanswered.join(", ")} — they signed
              up before the question was added, and count toward nothing above.
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Pools</h2>
        <p className="text-sm opacity-80">
          What each person&rsquo;s shortlist will be drawn from: their own two
          choices from sign-up, plus one from every other participant. Four
          distinct choices are needed before the exchange unlocks.
        </p>

        {poolsError ? (
          <p className="rounded-xl border border-amber-500/40 px-4 py-3 text-sm">
            The pools could not be read ({poolsError}). Everything else on this
            page still works.
          </p>
        ) : null}

        {!poolsError && pools.length === 0 ? (
          <p className="text-sm opacity-80">
            Nothing to show until the draw has run.
          </p>
        ) : null}

        {/*
          Behind a button: it is dozens of images at once, and most visits here
          are for something else.
        */}
        {pools.length > 0 ? (
          <button
            className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            onClick={() => setShowPoolArt((shown) => !shown)}
            type="button"
          >
            {showPoolArt ? "Hide card pictures" : "Show card pictures"}
          </button>
        ) : null}

        <ul className="space-y-4">
          {pools.map((pool) => (
            <li
              className="rounded-xl border border-slate-300/25 p-4 text-sm"
              key={pool.name}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong>{pool.name}</strong>
                <span
                  className={`text-xs ${
                    pool.distinctCount >= 4 ? "opacity-70" : "text-amber-400"
                  }`}
                >
                  {pool.distinctCount} distinct
                  {pool.awaiting.length > 0
                    ? ` · waiting on ${pool.awaiting.length}`
                    : " · everyone has picked"}
                </span>
              </div>

              <dl className="mt-3 space-y-3">
                <div>
                  <dt className="text-xs uppercase tracking-wide opacity-60">
                    Their own two
                  </dt>
                  <dd>
                    <PoolOptions
                      options={pool.own.map((pick) => ({ pick }))}
                      showArt={showPoolArt}
                    />
                  </dd>
                </div>

                <div>
                  <dt className="text-xs uppercase tracking-wide opacity-60">
                    Chosen for them ({pool.contributed.length})
                  </dt>
                  <dd>
                    {pool.contributed.length === 0 ? (
                      <p className="mt-1 opacity-70">Nobody has picked yet.</p>
                    ) : (
                      <PoolOptions
                        options={pool.contributed}
                        showArt={showPoolArt}
                      />
                    )}
                  </dd>
                </div>

                {pool.awaiting.length > 0 ? (
                  <div>
                    <dt className="text-xs uppercase tracking-wide opacity-60">
                      Still to pick for them
                    </dt>
                    <dd className="mt-1 opacity-70">{pool.awaiting.join(", ")}</dd>
                  </div>
                ) : null}
              </dl>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Edit a participant</h2>
        <p className="text-sm opacity-80">
          Leave a box empty to leave it alone, or type <code>none</code> to
          clear it. Assignments and reveal links are never affected.
        </p>

        <form
          action={(formData) => dispatch(() => updateParticipantAction(formData))}
          className="space-y-3"
        >
          <label className="block space-y-1">
            <span className="text-sm font-medium">Name</span>
            <input className={FIELD_CLASS} name="name" required type="text" />
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium">Email</span>
            <input
              className={FIELD_CLASS}
              name="email"
              placeholder="leave empty to keep"
              type="email"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium">Colour to avoid</span>
            <input
              className={FIELD_CLASS}
              list="admin-colour-options"
              name="color"
              placeholder="leave empty to keep"
              type="text"
            />
            <datalist id="admin-colour-options">
              {COLOR_CHOICES.filter((c) => c.value !== "").map((c) => (
                <option key={c.value} value={c.value} />
              ))}
              <option value="none" />
            </datalist>
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium">
              Discord <span className="opacity-70">— numeric user id</span>
            </span>
            <input
              className={FIELD_CLASS}
              name="discord"
              onChange={(event) => setDiscordDraft(event.target.value)}
              placeholder="185432109876543210 — leave empty to keep"
              type="text"
              value={discordDraft}
            />
            <DiscordHint raw={discordDraft} />
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium">Theme to avoid</span>
            <input className={FIELD_CLASS} name="veto" type="text" />
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium">Theme they&rsquo;d like</span>
            <input className={FIELD_CLASS} name="wish" type="text" />
          </label>

          <button
            className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800"
            disabled={pending}
            type="submit"
          >
            {pending ? "Saving…" : "Save changes"}
          </button>
        </form>
      </section>
    </div>
  );
}
