/** Map technical LLM errors to clear Indonesian messages for the editor UI. */
export function formatLLMErrorForUser(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("GEMINI_API_KEY")) {
    return "GEMINI_API_KEY belum diatur. Buat kunci gratis di https://aistudio.google.com/apikey lalu tambahkan ke .env (jangan pernah commit .env).";
  }
  if (message.includes("Gemini API error 429")) {
    return "Kuota gratis Gemini sedang penuh. Tunggu sebentar, lalu coba lagi.";
  }
  if (
    message.includes("Gemini API error 503") ||
    message.includes("high demand") ||
    message.includes("UNAVAILABLE")
  ) {
    return "Gemini sedang sibuk. Coba lagi dalam beberapa detik.";
  }
  if (message.includes("Gemini API error")) {
    return `Gagal menghubungi Gemini: ${message}`;
  }
  if (message.includes("Gemini blocked")) {
    return `Permintaan ditolak oleh Gemini: ${message}`;
  }
  return message;
}
