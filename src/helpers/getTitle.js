import apiRequestRawHtml from "./apiRequestRawHtml";
import DomParser from "dom-parser";
import seriesFetcher from "./seriesFetcher";

export default async function getTitle(id) {
  if (!/^tt\d+$/.test(id)) throw new Error("Invalid IMDb title ID");

  const parser = new DomParser();
  const html = await apiRequestRawHtml(`https://www.imdb.com/title/${id}/`);
  const dom = parser.parseFromString(html);
  const nextData = dom.getElementsByAttribute("id", "__NEXT_DATA__");

  if (!nextData?.[0]?.textContent) {
    throw new Error("IMDb title data was not available");
  }

  const json = JSON.parse(nextData[0].textContent);
  const props = json?.props?.pageProps;
  const above = props?.aboveTheFoldData || {};
  const main = props?.mainColumnData || {};

  if (!above?.titleText?.text) {
    throw new Error("IMDb returned incomplete title details");
  }

  const getCredits = (categoryId, withIds = false) => {
    const category = above.principalCredits?.find(
      (entry) => entry?.category?.id === categoryId
    );

    return (category?.credits || []).map((credit) => {
      if (withIds) {
        return {
          id: credit?.name?.id || null,
          name: credit?.name?.nameText?.text || "",
        };
      }
      return credit?.name?.nameText?.text || "";
    }).filter((value) => (typeof value === "string" ? value : value.name));
  };

  const release = above.releaseDate || {};
  const releaseDate =
    release.year && release.month && release.day
      ? new Date(Date.UTC(release.year, release.month - 1, release.day)).toISOString()
      : null;

  const genres = (above.genres?.genres || []).map((genre) => ({
    id: genre.id,
    name: genre.text || genre.id,
  }));

  const result = {
    id,
    review_api_path: `/reviews/${id}`,
    imdb: `https://www.imdb.com/title/${id}/`,
    contentType: above.titleType?.text || above.titleType?.id || null,
    contentRating: above.certificate?.rating || "N/A",
    isSeries: Boolean(above.titleType?.isSeries),
    productionStatus: above.productionStatus?.currentProductionStage?.id || null,
    isReleased: above.productionStatus?.currentProductionStage?.id === "released",
    title: above.titleText?.text || null,
    originalTitle: above.originalTitleText?.text || above.titleText?.text || null,
    image: above.primaryImage?.url || null,
    images: (main.titleMainImages?.edges || [])
      .filter((edge) => edge?.__typename === "ImageEdge" && edge?.node?.url)
      .map((edge) => edge.node.url),
    plot: above.plot?.plotText?.plainText || "",
    runtime: above.runtime?.displayableProperty?.value?.plainText || "",
    runtimeSeconds: above.runtime?.seconds || 0,
    rating: {
      count: above.ratingsSummary?.voteCount || 0,
      star: above.ratingsSummary?.aggregateRating || 0,
    },
    award: {
      wins: main.wins?.total || 0,
      nominations: main.nominations?.total || 0,
    },
    genre: genres.map((genre) => genre.id),
    genres,
    releaseDetailed: {
      date: releaseDate,
      day: release.day ?? null,
      month: release.month ?? null,
      year: release.year ?? null,
      releaseLocation: {
        country: main.releaseDate?.country?.text || null,
        cca2: main.releaseDate?.country?.id || null,
      },
      originLocations: (main.countriesOfOrigin?.countries || []).map((country) => ({
        country: country.text,
        cca2: country.id,
      })),
    },
    year: release.year ?? above.releaseYear?.year ?? null,
    spokenLanguages: (main.spokenLanguages?.spokenLanguages || []).map((language) => ({
      language: language.text,
      id: language.id,
    })),
    filmingLocations: (main.filmingLocations?.edges || [])
      .map((edge) => edge?.node?.text)
      .filter(Boolean),
    actors: getCredits("cast"),
    actors_v2: getCredits("cast", true),
    creators: getCredits("creator"),
    creators_v2: getCredits("creator", true),
    directors: getCredits("director"),
    directors_v2: getCredits("director", true),
    writers: getCredits("writer"),
    writers_v2: getCredits("writer", true),
    top_credits: (above.principalCredits || []).map((entry) => ({
      id: entry?.category?.id || null,
      name: entry?.category?.text || "",
      credits: (entry?.credits || []).map((credit) => credit?.name?.nameText?.text).filter(Boolean),
    })),
  };

  if (above.titleType?.isSeries) {
    Object.assign(result, await seriesFetcher(id));
  }

  return result;
}
