/** Map technical LLM errors to clear Indonesian messages for the editor UI. */
export function formatLLMErrorForUser(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("GEMINI_API_KEY")) {
    return "GEMINI_API_KEY belum diatur. Buat kunci gratis di https://aistudio.google.com/apikey lalu tambahkan ke .env (jangan pernah commit .env).";
  }
  if (message.includes("Gemini API error 503") || message.includes("UNAVAILABLE")) {
    return "Server Gemini sedang sibuk (503). Coba lagi beberapa saat lagi.";
  }
  if (message.includes("Gemini API error 429") || /quota|rate.?limit/i.test(message)) {
    return "Kuota gratis Gemini sedang penuh atau terlalu banyak permintaan (429). Tunggu sebentar lalu coba lagi.";
  }
  if (message.includes("Gemini API error 404")) {
    return "Model Gemini tidak tersedia (404). Periksa GEMINI_MODEL di .env.";
  }
  if (message.includes("Gemini API error")) {
    return `Gagal menghubungi Gemini: ${message}`;
  }
  if (message.includes("Gemini blocked")) {
    return `Permintaan ditolak oleh Gemini: ${message}`;
  }
  return message;
}
