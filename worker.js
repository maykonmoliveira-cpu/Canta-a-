export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/youtube-search") {
      if (request.method !== "GET") {
        return Response.json({ error: "Método não permitido." }, { status: 405 });
      }

      const query = (url.searchParams.get("q") || "").trim();
      if (query.length < 2 || query.length > 100) {
        return Response.json({ error: "Digite uma busca entre 2 e 100 caracteres." }, { status: 400 });
      }

      if (!env.YOUTUBE_API_KEY) {
        return Response.json({ error: "A chave do YouTube ainda não foi configurada no Cloudflare." }, { status: 503 });
      }

      const params = new URLSearchParams({
        part: "snippet",
        type: "video",
        videoEmbeddable: "true",
        videoSyndicated: "true",
        maxResults: "10",
        q: query,
        key: env.YOUTUBE_API_KEY
      });

      try {
        const ytResponse = await fetch("https://www.googleapis.com/youtube/v3/search?" + params.toString());
        const ytData = await ytResponse.json();

        if (!ytResponse.ok) {
          return Response.json({ error: "O YouTube não conseguiu concluir a busca.", details: ytData.error?.message || "Erro na API." }, { status: 502 });
        }

        const items = (ytData.items || [])
          .filter(item => item.id?.videoId)
          .map(item => ({
            videoId: item.id.videoId,
            title: item.snippet?.title || "Vídeo do YouTube",
            channelTitle: item.snippet?.channelTitle || "",
            thumbnail: item.snippet?.thumbnails?.medium?.url || item.snippet?.thumbnails?.default?.url || ""
          }));

        return Response.json({ items }, {
          headers: { "Cache-Control": "public, max-age=60" }
        });
      } catch {
        return Response.json({ error: "Falha ao conectar ao YouTube. Tente novamente." }, { status: 502 });
      }
    }

    return env.ASSETS.fetch(request);
  }
};
