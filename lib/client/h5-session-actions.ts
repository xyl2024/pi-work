export function renameH5Session(slug: string, sessionId: string, name: string): Promise<void> {
  return fetch(`/api/h5/${encodeURIComponent(slug)}/rename`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId, name }),
  }).then((res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  });
}
