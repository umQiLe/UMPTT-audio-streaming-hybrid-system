// Use the same identity as the open classroom. Send it only to same-origin
// API endpoints and never put it in an analytics or PDF download link.
export async function classroomRequest(user, endpoint, cancel) {
  const deadline = AbortSignal.timeout(15000);
  const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline;
  signal.throwIfAborted();
  // The identity provider may be offline before the HTTP request even starts.
  const proof = await new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    user.getIdToken().then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
  signal.throwIfAborted();
  return fetch(`/api/${endpoint}`, {
    signal,
    cache: "no-store",
    redirect: "error",
    headers: { Authorization: `Bearer ${proof}` },
  });
}
