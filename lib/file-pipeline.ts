import { CHUNK_SIZE, TRANSFER_WINDOW, type Transfer } from "./protocol";

export async function sendFileChunks(
  file: File,
  getTransfer: () => Transfer | undefined,
  sendChunk: (offset: number, data: ArrayBuffer) => Promise<void>,
) {
  let sent = getTransfer()?.offset ?? 0;
  const inFlight: Promise<{ error?: unknown }>[] = [];
  try {
    while (inFlight.length || getTransfer()?.status === "transferring") {
      if (
        getTransfer()?.status === "transferring" &&
        sent < file.size &&
        inFlight.length < TRANSFER_WINDOW
      ) {
        const offset = sent;
        const data = await file
          .slice(offset, offset + CHUNK_SIZE)
          .arrayBuffer();
        if (getTransfer()?.status !== "transferring") continue;
        sent += data.byteLength;
        inFlight.push(
          sendChunk(offset, data).then(
            () => ({}),
            (error: unknown) => ({ error }),
          ),
        );
      } else if (inFlight.length) {
        const result = await inFlight.shift()!;
        if ("error" in result) throw result.error;
      } else {
        break;
      }
    }
  } finally {
    // Settle queued requests before a resumed pump can reuse their offsets.
    await Promise.all(inFlight);
  }
}
