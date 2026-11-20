export async function releaseTextileQuote(send) {
  try {
    const result = await send();
    if (!result.response.ok) {
      return {
        ok: false,
        status: result.response.status,
        message: 'Textile could not confirm quote release; it will expire at the displayed deadline.',
      };
    }
    return { ok: true, status: 200 };
  } catch {
    return {
      ok: false,
      status: 502,
      message: 'Textile’s release reply was interrupted. I can’t tell whether it released the quote; if it remains active, it will expire at the displayed deadline.',
    };
  }
}
