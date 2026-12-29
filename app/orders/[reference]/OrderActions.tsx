"use client";

// The action buttons on the detail page. This component only collects the
// actor (and hold reason) and POSTs to the actions API; the server checks
// every rule again. Buttons for moves that are not allowed right now are
// hidden — a convenience, not the enforcement. The stage sent as
// expectedStage is the one this page was rendered with, so if someone else
// moved the order meanwhile, the API answers 409 and we show its message.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { canAdvance, canHold, canResume, nextStage } from "@/lib/rules";
import type { OrderRecord } from "@/lib/orders";
import type { ActionType } from "@/lib/types";

export default function OrderActions({ order }: { order: OrderRecord }) {
  const router = useRouter();
  const [actor, setActor] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const destination = nextStage(order.stage);
  const actorReady = actor.trim() !== "";

  async function send(type: ActionType) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/orders/${order.reference}/actions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type,
          actor,
          expectedStage: order.stage,
          ...(type === "hold" ? { reason } : {}),
        }),
      });
      const data: { error?: unknown } | null = await response
        .json()
        .catch(() => null);
      if (!response.ok) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "Something went wrong. Refresh the page and try again.",
        );
        return;
      }
      setReason("");
      router.refresh(); // re-render the server page with the new stage/history
    } catch {
      setError("Could not reach the server. Refresh the page and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="actions-box">
      <label>
        Your name (recorded in history)
        <input
          value={actor}
          onChange={(e) => setActor(e.target.value)}
          placeholder="e.g. Sam"
        />
      </label>

      {canAdvance(order.stage) && destination !== null && (
        <button
          type="button"
          disabled={busy || !actorReady}
          onClick={() => send("advance")}
        >
          Advance to {destination}
        </button>
      )}

      {canHold(order.stage) && (
        <>
          <label>
            Hold reason
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why is this order paused?"
            />
          </label>
          <button
            type="button"
            disabled={busy || !actorReady || reason.trim() === ""}
            onClick={() => send("hold")}
          >
            Put on hold
          </button>
        </>
      )}

      {canResume(order.stage) && (
        <button
          type="button"
          disabled={busy || !actorReady}
          onClick={() => send("resume")}
        >
          Resume to {order.heldFrom}
        </button>
      )}

      {order.stage === "DELIVERED" && <p>Delivered — no actions available.</p>}

      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
