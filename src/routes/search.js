import { Hono } from "hono";
import { apiRequestJson } from "../helpers/apiRequestRawHtml";
import getTitle from "../helpers/getTitle";
import searchTmdbExact from "../helpers/searchTmdbExact";

const search = new Hono();

const normalizeTitle = (value = "") =>
  String(value)
    .normalize("NFKD")
    .replace(/[’']/g, "")
    .replace(/[&]/g, " and ")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

const isRateLimited = (error) => {
  const message = String(error?.message || "").toLowerCase();
  return error?.status === 429 ||
    message.includes("too many") ||
    message.includes("rate limit") ||
    message.includes("429");
};

search.get("/", async (c) => {
  const rawQuery = (c.req.query("query") || "").trim();
  const requestedYear = c.req.query("year");
  const requestedType = c.req.query("type");

  if (!rawQuery) {
    return c.json(
      { found: false, query: null, message: "Query parameter is required", result: null },
      400
    );
  }

  // Accept either /search?query=King&year=2026 or /search?query=King-2026.
  const yearMatch = rawQuery.match(/[\s._-]+((?:18|19|20|21)\d{2})$/);
  const queryTitle = yearMatch ? rawQuery.slice(0, yearMatch.index).trim() : rawQuery;
  const year = requestedYear || (yearMatch ? yearMatch[1] : null);
  const normalizedQuery = normalizeTitle(queryTitle);
  const allowedTypes = ["movie", "tvSeries", "tvMovie"];

  if (!normalizedQuery) {
    return c.json(
      { found: false, query: rawQuery, message: "A valid title is required", result: null },
      400
    );
  }

  if (year && !/^\d{4}$/.test(year)) {
    return c.json(
      { found: false, query: rawQuery, message: "Year must be a four-digit year", result: null },
      400
    );
  }

  if (requestedType && !allowedTypes.includes(requestedType)) {
    return c.json(
      { found: false, query: rawQuery, message: "Type must be movie, tvSeries, or tvMovie", result: null },
      400
    );
  }

  let imdbError = null;

  // Primary source: IMDb. Preserve its richer title payload whenever available.
  try {
    const suggestionUrl =
      `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(queryTitle)}.json?includeVideos=0`;
    const data = await apiRequestJson(suggestionUrl);
    const candidates = (data?.d || [])
      .filter((node) => node?.id && allowedTypes.includes(node.qid))
      .map((node) => ({
        id: node.id,
        title: node.l || "",
        year: node.y ?? null,
        type: node.qid,
        normalizedTitle: normalizeTitle(node.l || ""),
      }))
      .filter((node) => node.normalizedTitle === normalizedQuery)
      .filter((node) => !year || String(node.year) === String(year))
      .filter((node) => !requestedType || node.type === requestedType);

    if (candidates.length) {
      const selected = candidates[0];
      const details = await getTitle(selected.id);
      details.source = "imdb";

      return c.json({
        found: true,
        query: rawQuery,
        matched: {
          id: selected.id,
          title: selected.title,
          year: selected.year,
          type: selected.type,
          imdb: `https://www.imdb.com/title/${selected.id}/`,
          source: "imdb",
        },
        result: details,
      });
    }

    imdbError = new Error("IMDb returned no exact title match");
  } catch (error) {
    imdbError = error;
  }

  // Fallback: TMDB is used only when IMDb errors, is rate-limited, or has no exact match.
  try {
    const fallback = await searchTmdbExact({
      query: queryTitle,
      year,
      requestedType,
      apiKey: c.env?.TMDB_API_KEY,
    });

    if (fallback) {
      return c.json({
        found: true,
        query: rawQuery,
        matched: { ...fallback.matched, source: "tmdb_fallback" },
        result: fallback.result,
        fallback: {
          used: true,
          reason: isRateLimited(imdbError) ? "imdb_rate_limited" : "imdb_unavailable_or_no_exact_match",
        },
      });
    }

    return c.json(
      {
        found: false,
        query: rawQuery,
        error: "not_found",
        message: "No exact title match found in IMDb or TMDB.",
        result: null,
      },
      404
    );
  } catch (fallbackError) {
    const notConfigured = fallbackError?.code === "TMDB_NOT_CONFIGURED";
    return c.json(
      {
        found: false,
        query: rawQuery,
        error: isRateLimited(imdbError) ? "rate_limited" : "sources_unavailable",
        message: notConfigured
          ? "IMDb is temporarily unavailable or rate-limited. Configure the TMDB_API_KEY Worker secret to enable automatic fallback."
          : "IMDb and TMDB could not complete the search. Please try again later.",
        result: null,
        fallback: { used: false, reason: notConfigured ? "tmdb_api_key_missing" : "tmdb_request_failed" },
      },
      notConfigured ? 503 : 502
    );
  }
});

export default search;
