const TMDB_BASE = "https://api.themoviedb.org/3";
const IMAGE_BASE = "https://image.tmdb.org/t/p/";

const normalizeTitle = (value = "") =>
  String(value)
    .normalize("NFKD")
    .replace(/[’']/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

async function tmdbRequest(path, apiKey) {
  const url = new URL(`${TMDB_BASE}${path}`);
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("language", "en-US");
  const response = await fetch(url.toString(), {
    headers: { accept: "application/json" },
  });
  if (!response.ok) {
    const error = new Error(`TMDB request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

const imageUrl = (path, size = "original") =>
  path ? `${IMAGE_BASE}${size}${path}` : null;

export default async function searchTmdbExact({
  query,
  year,
  requestedType,
  apiKey,
}) {
  if (!apiKey) {
    const error = new Error("TMDB fallback is not configured");
    error.code = "TMDB_NOT_CONFIGURED";
    throw error;
  }

  const types =
    requestedType === "tvSeries"
      ? ["tv"]
      : requestedType === "movie" || requestedType === "tvMovie"
        ? ["movie"]
        : ["movie", "tv"];

  const pages = await Promise.all(
    types.map(async (type) => {
      const params = new URLSearchParams({ query, include_adult: "false" });
      if (year) {
        params.set(type === "movie" ? "year" : "first_air_date_year", String(year));
      }
      const data = await tmdbRequest(
        `/search/${type}?${params.toString()}`,
        apiKey
      );
      return (data.results || []).map((item) => ({
        ...item,
        media_type: type,
        matchedTitle: type === "movie" ? item.title : item.name,
        matchedYear: (type === "movie" ? item.release_date : item.first_air_date || "")
          ?.slice(0, 4) || null,
      }));
    })
  );

  const candidates = pages
    .flat()
    .filter((item) => normalizeTitle(item.matchedTitle) === normalizeTitle(query))
    .filter((item) => !year || String(item.matchedYear) === String(year));

  if (!candidates.length) return null;

  candidates.sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0));
  const selected = candidates[0];
  const detail = await tmdbRequest(
    `/${selected.media_type}/${selected.id}?append_to_response=credits,external_ids,release_dates,content_ratings`,
    apiKey
  );

  const credits = detail.credits || {};
  const cast = (credits.cast || []).slice(0, 20);
  const crew = credits.crew || [];
  const directors = crew.filter((person) => person.job === "Director");
  const writers = crew.filter((person) =>
    ["Writer", "Screenplay", "Story", "Teleplay"].includes(person.job)
  );
  const genres = detail.genres || [];
  const releaseYear = (selected.media_type === "movie"
    ? detail.release_date
    : detail.first_air_date || "")?.slice(0, 4) || null;
  const imdbId = detail.external_ids?.imdb_id || detail.imdb_id || null;
  const title = selected.media_type === "movie" ? detail.title : detail.name;
  const originalTitle = selected.media_type === "movie"
    ? detail.original_title
    : detail.original_name;

  const result = {
    id: imdbId,
    tmdbId: detail.id,
    source: "tmdb",
    review_api_path: imdbId ? `/reviews/${imdbId}` : null,
    imdb: imdbId ? `https://www.imdb.com/title/${imdbId}/` : null,
    tmdb: `https://www.themoviedb.org/${selected.media_type}/${detail.id}`,
    contentType: selected.media_type === "movie" ? "Movie" : "TV Series",
    contentRating: "N/A",
    isSeries: selected.media_type === "tv",
    productionStatus: detail.status || null,
    isReleased: selected.media_type === "movie"
      ? Boolean(detail.release_date && detail.release_date <= new Date().toISOString().slice(0, 10))
      : Boolean(detail.first_air_date && detail.first_air_date <= new Date().toISOString().slice(0, 10)),
    title,
    originalTitle: originalTitle || title,
    image: imageUrl(detail.poster_path),
    images: [imageUrl(detail.poster_path), imageUrl(detail.backdrop_path)].filter(Boolean),
    plot: detail.overview || "",
    runtime: selected.media_type === "movie"
      ? (detail.runtime ? `${detail.runtime} min` : "")
      : (detail.episode_run_time?.[0] ? `${detail.episode_run_time[0]} min` : ""),
    runtimeSeconds: selected.media_type === "movie" ? (detail.runtime || 0) * 60 : 0,
    rating: {
      count: detail.vote_count || 0,
      star: detail.vote_average || 0,
    },
    award: { wins: 0, nominations: 0 },
    genre: genres.map((genre) => genre.name),
    genres: genres.map((genre) => ({ id: genre.id, name: genre.name })),
    releaseDetailed: {
      date: selected.media_type === "movie" ? detail.release_date || null : detail.first_air_date || null,
      day: null,
      month: null,
      year: releaseYear ? Number(releaseYear) : null,
      releaseLocation: { country: null, cca2: null },
      originLocations: (detail.origin_country || []).map((country) => ({
        country,
        cca2: country,
      })),
    },
    year: releaseYear ? Number(releaseYear) : null,
    spokenLanguages: (detail.spoken_languages || []).map((language) => ({
      language: language.english_name || language.name,
      id: language.iso_639_1,
    })),
    filmingLocations: [],
    actors: cast.map((person) => person.name),
    actors_v2: cast.map((person) => ({ id: null, name: person.name })),
    creators: (detail.created_by || []).map((person) => person.name),
    creators_v2: (detail.created_by || []).map((person) => ({ id: person.id, name: person.name })),
    directors: directors.map((person) => person.name),
    directors_v2: directors.map((person) => ({ id: person.id, name: person.name })),
    writers: writers.map((person) => person.name),
    writers_v2: writers.map((person) => ({ id: person.id, name: person.name })),
    top_credits: [
      { id: "cast", name: "Cast", credits: cast.slice(0, 10).map((person) => person.name) },
      { id: "director", name: "Director", credits: directors.map((person) => person.name) },
      { id: "writer", name: "Writer", credits: writers.map((person) => person.name) },
    ].filter((item) => item.credits.length),
    seasons: selected.media_type === "tv" ? (detail.seasons || []).map((season) => ({
      id: season.season_number,
      name: season.name,
      episode_count: season.episode_count,
      air_date: season.air_date,
      poster: imageUrl(season.poster_path),
    })) : undefined,
    external_ids: detail.external_ids || {},
  };

  return {
    matched: {
      id: imdbId || `tmdb:${selected.media_type}:${detail.id}`,
      title,
      year: result.year,
      type: selected.media_type === "movie" ? "movie" : "tvSeries",
      imdb: result.imdb,
      tmdb: result.tmdb,
    },
    result,
  };
}
