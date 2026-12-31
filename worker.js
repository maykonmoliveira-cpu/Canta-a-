export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/lyrics-search") {
      if (request.method !== "GET") return Response.json({ error: "Método não permitido." }, { status: 405 });
      const title = (url.searchParams.get("title") || "").trim().slice(0, 120);
      const artist = (url.searchParams.get("artist") || "").trim().slice(0, 120);
      if (title.length < 2) return Response.json({ error: "Informe o título da música." }, { status: 400 });
      try {
        const params = new URLSearchParams({ track_name: title });
        if (artist) params.set("artist_name", artist);
        const response = await fetch("https://lrclib.net/api/search?" + params.toString(), {
          headers: { "Accept": "application/json", "Lrclib-Client": "Canta-ae/1.0 (https://github.com/maykonmoliveira-cpu/Canta-a-)" },
          signal: AbortSignal.timeout(10000)
        });
        if (response.status === 429) return Response.json({ error: "Muitas buscas de letras. Aguarde um pouco e tente novamente." }, { status: 429, headers: { "Retry-After": response.headers.get("Retry-After") || "2" } });
        if (!response.ok) return Response.json({ error: "O serviço de letras está temporariamente indisponível." }, { status: 502 });
        const records = await response.json();
        const normalize = value => (value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\b(official audio|official video|lyrics|lyric video|music video|visualizer|karaoke|remastered|audio|video|hd|4k)\b/g, " ").replace(/\s+/g, " ").trim();
        const wantedTitle = normalize(title);
        const wantedArtist = normalize(artist);
        const similarity = (a, b) => {
          if (!a || !b) return 0;
          if (a === b) return 1;
          if (a.includes(b) || b.includes(a)) return Math.min(a.length, b.length) / Math.max(a.length, b.length);
          const aa = new Set(a.split(" "));
          const bb = new Set(b.split(" "));
          const intersection = [...aa].filter(word => bb.has(word)).length;
          return intersection / new Set([...aa, ...bb]).size;
        };
        const ranked = (Array.isArray(records) ? records : []).map(record => {
          const titleScore = similarity(normalize(record.trackName), wantedTitle);
          const artistScore = wantedArtist ? similarity(normalize(record.artistName), wantedArtist) : 0;
          const titleMatch = titleScore >= 0.78;
          const artistMatch = !wantedArtist || artistScore >= 0.65;
          return { record, score: titleScore * 0.8 + artistScore * 0.2, exactMatch: titleMatch && artistMatch };
        }).filter(item => item.exactMatch && item.record.syncedLyrics && !item.record.instrumental).sort((a, b) => b.score - a.score);
        const match = ranked[0]?.record;
        if (!match) return Response.json({ found: false, reason: "Não encontramos uma letra sincronizada compatível com o título e o artista desta música. Tente selecionar outro vídeo ou pesquisar pelo nome da música e do cantor." }, { headers: { "Cache-Control": "public, max-age=60" } });
        return Response.json({
          found: true,
          id: match.id,
          title: match.trackName,
          artist: match.artistName,
          duration: match.duration,
          syncedLyrics: match.syncedLyrics,
          provider: "LRCLIB"
        }, { headers: { "Cache-Control": "public, max-age=1800" } });
      } catch {
        return Response.json({ error: "Não foi possível consultar as letras agora." }, { status: 502 });
      }
    }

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
        part: "snippet", type: "video", videoEmbeddable: "true", videoSyndicated: "true",
        maxResults: "10", q: query, key: env.YOUTUBE_API_KEY
      });
      try {
        const ytResponse = await fetch("https://www.googleapis.com/youtube/v3/search?" + params.toString());
        const ytData = await ytResponse.json();
        if (!ytResponse.ok) return Response.json({ error: "O YouTube não conseguiu concluir a busca.", details: ytData.error?.message || "Erro na API." }, { status: 502 });
        const items = (ytData.items || []).filter(item => item.id?.videoId).map(item => ({
          videoId: item.id.videoId,
          title: item.snippet?.title || "Vídeo do YouTube",
          channelTitle: item.snippet?.channelTitle || "",
          thumbnail: item.snippet?.thumbnails?.medium?.url || item.snippet?.thumbnails?.default?.url || ""
        }));
        return Response.json({ items }, { headers: { "Cache-Control": "public, max-age=60" } });
      } catch {
        return Response.json({ error: "Falha ao conectar ao YouTube. Tente novamente." }, { status: 502 });
      }
    }
    return env.ASSETS.fetch(request);
  }
};