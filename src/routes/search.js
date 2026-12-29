import { Hono } from "hono";
import { apiRequestJson } from "../helpers/apiRequestRawHtml";
import getTitle from "../helpers/getTitle";

const search = new Hono();

const normalizeTitle = (value = "") =>
  String(value)
    .normalize("NFKD")
    .replace(/[’']/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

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

    if (!candidates.length) {
      return c.json(
        {
          found: false,
          query: rawQuery,
          message: "No exact IMDb title match found",
          result: null,
        },
        404
      );
    }

    // If IMDb returns duplicate exact matches, prefer the candidate with the
    // requested year/type; otherwise retain IMDb's own ordering.
    const selected = candidates[0];
    const details = await getTitle(selected.id);

    return c.json({
      found: true,
      query: rawQuery,
      matched: {
        id: selected.id,
        title: selected.title,
        year: selected.year,
        type: selected.type,
        imdb: `https://www.imdb.com/title/${selected.id}/`,
      },
      result: details,
    });
  } catch (error) {
    const message = error?.message || "IMDb request failed";
    const tooMany = message.toLowerCase().includes("too many");
    return c.json(
      {
        found: false,
        query: rawQuery,
        message: tooMany
          ? "IMDb rate limit reached. Please try again later."
          : "Unable to retrieve IMDb title details. Please try again later.",
        result: null,
      },
      502
    );
  }
});

export default search;
