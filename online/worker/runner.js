/** Only requests originating in a known, authenticated room reach Python. */
export async function ready(container) {
  if (!container.running) {
    container.start({
      image: container.images.referee,
      instance: "standard-2",
      enableInternet: false,
    });
  }
  await container.setInactivityTimeout(60_000);
  const port = container.getTcpPort(8080);
  for (let i = 0; i < 90; i++) {
    try {
      const response = await port.fetch("http://container/health", { signal: AbortSignal.timeout(1000) });
      await response.body?.cancel();
      if (response.ok) return;
    } catch {
      // Boot may have been requested before the HTTP server began listening.
    }
    await scheduler.wait(250);
  }
  throw new Error("referee unavailable");
}

export async function* streamEvents(response) {
  if (!response.ok || !response.body) throw new Error("match not started");
  let text = "";
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (text + chunk).split("\n");
    text = lines.pop();
    if (text.length > 128 * 1024) throw new Error("invalid event");
    for (const line of lines) {
      if (line) yield JSON.parse(line);
    }
  }
  if (text) throw new Error("truncated response");
}
