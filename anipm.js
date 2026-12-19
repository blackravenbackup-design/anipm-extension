const mangayomiSources = [
  {
    "name": "AniPM",
    "id": 914820357,
    "baseUrl": "https://anipm.pk",
    "apiUrl": "https://anipm.pk/api",
    "lang": "en",
    "typeSource": "single",
    "iconUrl": "https://anipm.pk/icon.png",
    "dateFormat": "",
    "dateFormatLocale": "",
    "isNsfw": false,
    "hasCloudflare": false,
    "sourceCodeUrl": "https://raw.githubusercontent.com/blackravenbackup-design/anipm-extension/main/anipm.js",
    "version": "1.0.1",
    "isManga": false,
    "itemType": 1,
    "isFullData": false,
    "appMinVerReq": "0.5.0",
    "additionalParams": "",
    "sourceCodeLanguage": 1
  }
];

class DefaultExtension extends MProvider {
  constructor() {
    super();
    this.client = new Client();
  }

  get baseUrl() {
    return this.source.baseUrl || "https://anipm.pk";
  }

  getHeaders(url) {
    return {
      "Referer": this.baseUrl + "/",
      "Origin": this.baseUrl,
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    };
  }

  _coverUrl(poster) {
    if (!poster) return "";
    if (poster.startsWith("http://") || poster.startsWith("https://")) {
      return poster;
    }
    return this.baseUrl + (poster.startsWith("/") ? poster : "/" + poster);
  }

  _itemLink(item) {
    const source = item.source === "anilist" ? "anilist" : "settlar";
    const id = source === "anilist" ? (item.anilistId || item.id) : item.id;
    return `${source}:${id}`;
  }

  _parseRef(ref) {
    const clean = String(ref || "").trim();
    if (clean.startsWith("anilist:")) {
      return { source: "anilist", id: clean.slice("anilist:".length) };
    }
    if (clean.startsWith("settlar:")) {
      return { source: "settlar", id: clean.slice("settlar:".length) };
    }
    // Fallback for raw paths
    if (clean.includes("/anime/ani/")) {
      return { source: "anilist", id: clean.split("/anime/ani/")[1].split("?")[0] };
    }
    if (clean.includes("/anime/series/")) {
      return { source: "settlar", id: clean.split("/anime/series/")[1].split("?")[0] };
    }
    return { source: "settlar", id: clean };
  }

  _mapStatus(statusText) {
    const s = String(statusText || "").toLowerCase();
    if (s.includes("airing") || s.includes("releasing") || s.includes("ongoing")) return 0;
    if (s.includes("finished") || s.includes("completed")) return 1;
    if (s.includes("hiatus")) return 2;
    if (s.includes("cancel")) return 3;
    if (s.includes("not yet") || s.includes("upcoming")) return 5;
    return 5;
  }

  _mapListItems(items) {
    const list = [];
    if (!Array.isArray(items)) return list;
    for (const item of items) {
      if (!item || !item.title) continue;
      list.push({
        name: item.title,
        imageUrl: this._coverUrl(item.poster),
        link: this._itemLink(item)
      });
    }
    return list;
  }

  async _getJson(url) {
    const res = await this.client.get(url, this.getHeaders(url));
    return JSON.parse(res.body);
  }

  async getPopular(page) {
    const p = page || 1;
    const data = await this._getJson(`${this.baseUrl}/api/anime/browse?sort=popular&page=${p}`);
    return {
      list: this._mapListItems(data.items),
      hasNextPage: data.hasNextPage === true
    };
  }

  async getLatestUpdates(page) {
    const p = page || 1;
    const data = await this._getJson(`${this.baseUrl}/api/anime/latest-episodes?page=${p}`);
    return {
      list: this._mapListItems(data.items),
      hasNextPage: data.hasNextPage === true
    };
  }

  async search(query, page, filters) {
    const q = String(query || "").trim();
    if (!q) {
      let sort = "trending";
      if (Array.isArray(filters)) {
        for (const f of filters) {
          if (f && f.state !== undefined && f.values && f.values[f.state]) {
            sort = f.values[f.state].value || sort;
          }
        }
      }
      const p = page || 1;
      const data = await this._getJson(`${this.baseUrl}/api/anime/browse?sort=${encodeURIComponent(sort)}&page=${p}`);
      return {
        list: this._mapListItems(data.items),
        hasNextPage: data.hasNextPage === true
      };
    }

    const data = await this._getJson(`${this.baseUrl}/api/anime/search?q=${encodeURIComponent(q)}`);
    return {
      list: this._mapListItems(data.items),
      hasNextPage: false
    };
  }

  async getDetail(url) {
    const { source, id } = this._parseRef(url);
    const endpoint = source === "anilist"
      ? `${this.baseUrl}/api/anime/ani/${encodeURIComponent(id)}`
      : `${this.baseUrl}/api/anime/series/${encodeURIComponent(id)}`;

    const data = await this._getJson(endpoint);
    const episodes = [];

    if (Array.isArray(data.episodes)) {
      for (const ep of data.episodes) {
        const epNum = ep.number;
        const rawTitle = ep.title ? ep.title.trim() : "";
        const defaultName = `Episode ${epNum}`;
        const epName = rawTitle && rawTitle.toLowerCase() !== defaultName.toLowerCase()
          ? `${defaultName}: ${rawTitle}`
          : defaultName;
        const langs = [];
        if (ep.sub) langs.push("Sub");
        if (ep.dub) langs.push("Dub");
        const epUrl = `${source}|${id}|${epNum}`;

        episodes.push({
          name: epName,
          url: epUrl,
          dateUpload: ep.aired ? String(Date.parse(ep.aired) || "") : "",
          scanlator: langs.join(" / ")
        });
      }
    }

    // Mangayomi expects episodes in reverse order (latest first)
    episodes.reverse();

    const author = Array.isArray(data.studios) ? data.studios.join(", ") : "";
    const genres = Array.isArray(data.genres) ? data.genres : [];

    return {
      name: data.title || "",
      imageUrl: this._coverUrl(data.poster),
      link: `${source}:${id}`,
      description: data.synopsis || "",
      author: author,
      artist: "",
      status: this._mapStatus(data.status),
      genre: genres,
      chapters: episodes
    };
  }

  async getVideoList(url) {
    const parts = String(url || "").split("|");
    if (parts.length < 3) {
      throw new Error("Invalid episode URL format: " + url);
    }
    const [source, id, ep] = parts;
    const videos = [];

    const bootstrapUrl = `${this.baseUrl}/api/anime/playback-bootstrap/${encodeURIComponent(source)}/${encodeURIComponent(id)}?ep=${encodeURIComponent(ep)}&lang=sub`;
    const pb = await this._getJson(bootstrapUrl);
    const anilistId = source === "anilist"
      ? String(id)
      : (pb.core && pb.core.anilistId ? String(pb.core.anilistId) : "");

    // 1. Try Beta Server direct multi-audio HLS stream (.m3u8)
    if (anilistId) {
      try {
        const beta = await this._getJson(`${this.baseUrl}/api/anime/beta-server/${encodeURIComponent(anilistId)}`);
        const epInt = parseInt(ep, 10);
        if (beta && beta.available && Array.isArray(beta.episodes) && beta.episodes.indexOf(epInt) !== -1) {
          const watchPath = String(beta.path || "").replace(/^\/watch\//, "");
          const split = watchPath.lastIndexOf("-");
          if (split > 0 && beta.origin) {
            const origin = String(beta.origin).replace(/\/$/, "");
            const slug = watchPath.slice(0, split);
            const betaId = watchPath.slice(split + 1);
            const epPad = String(epInt).padStart(4, "0");
            const masterUrl = `${origin}/hls/${betaId}-${slug}/E${epPad}/master.m3u8`;
            videos.push({
              url: masterUrl,
              originalUrl: masterUrl,
              quality: "AniPM - Multi Audio (HLS)",
              headers: {
                "Referer": origin + "/",
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
              }
            });
          }
        }
      } catch (e) {
        // Ignore beta-server error
      }
    }

    const selection = pb.settlarSelection;
    if (!selection) {
      return videos;
    }

    const pkg = pb.anipmPackages && pb.anipmPackages.episodes
      ? pb.anipmPackages.episodes[String(ep)]
      : null;

    const channels = [];
    if (pb.availability && pb.availability.sub) {
      channels.push({ channel: "sub", label: "AniPM - Sub (Soft)" });
      if (pkg && pkg.subhard) {
        channels.push({ channel: "subhard", label: "AniPM - Sub (Hard)" });
      }
    }
    if (pb.availability && pb.availability.dub) {
      channels.push({ channel: "dub", label: "AniPM - Dub (Soft)" });
      if (pkg && pkg.dubhard) {
        channels.push({ channel: "dubhard", label: "AniPM - Dub (Hard)" });
      }
    }

    // Fallback if availability flags are absent
    if (channels.length === 0) {
      channels.push({ channel: "sub", label: "AniPM - Sub" });
    }

    const settlarHeaders = {
      "Referer": "https://embed.settlar.io/",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    };
    for (const ch of channels) {
      const sessionUrl =
        `${this.baseUrl}/api/anime/settlar/session` +
        `?selection=${encodeURIComponent(selection)}` +
        `&provider=anipm` +
        `&ep=${encodeURIComponent(ep)}` +
        `&channel=${encodeURIComponent(ch.channel)}` +
        `&telemetry=0`;

      try {
        const sess = await this._getJson(sessionUrl);
        if (sess && sess.embedUrl) {
          const match = String(sess.embedUrl).match(/t=([^&]+)/);
          if (match && match[1]) {
            const apiRes = await this.client.get(
              `https://embed.settlar.io/api/embed/session?t=${match[1]}`,
              {
                "Referer": "https://embed.settlar.io/embed/v1",
                "Accept": "application/json",
                "User-Agent": settlarHeaders["User-Agent"]
              }
            );
            const streamData = JSON.parse(apiRes.body);
            if (streamData && streamData.source) {
              const subs = Array.isArray(streamData.subtitles)
                ? streamData.subtitles.filter(s => s && s.url).map(s => ({
                    file: s.url,
                    label: s.label || "English"
                  }))
                : [];
              videos.push({
                url: streamData.source,
                originalUrl: streamData.source,
                quality: ch.label,
                headers: settlarHeaders,
                subtitles: subs
              });
            }
          }
        }
      } catch (e) {
        // Skip unavailable channel
      }
    }

    return videos;
  }

  getFilterList() {
    return [
      {
        type_name: "SelectFilter",
        name: "Sort",
        state: 0,
        values: [
          { type_name: "SelectOption", name: "Trending", value: "trending" },
          { type_name: "SelectOption", name: "Popular", value: "popular" },
          { type_name: "SelectOption", name: "Newest", value: "newest" }
        ]
      }
    ];
  }

  getSourcePreferences() {
    return [];
  }
}
