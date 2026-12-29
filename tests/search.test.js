const axios = require("axios");

test("search returns one exact title with full IMDb details", async () => {
  const response = await axios.get(
    "http://localhost:8787/search?query=Rise%20Roar%20Revolt"
  );

  expect(response.status).toBe(200);
  expect(response.data.found).toBe(true);
  expect(response.data.result).toBeTruthy();
  expect(response.data.result.id).toMatch(/^tt\d+$/);
  expect(response.data.result.title.toLowerCase()).toBe("rise roar revolt");
  expect(response.data.result).toHaveProperty("plot");
  expect(response.data.result).toHaveProperty("rating");
  expect(response.data.result).toHaveProperty("actors");
  expect(response.data.result).toHaveProperty("directors");
  expect(response.data).not.toHaveProperty("results");
});

test("search returns not found when there is no exact title match", async () => {
  try {
    await axios.get("http://localhost:8787/search?query=Definitely%20Not%20An%20IMDb%20Title%209876");
    throw new Error("Expected request to fail");
  } catch (error) {
    expect(error.response.status).toBe(404);
    expect(error.response.data.found).toBe(false);
    expect(error.response.data.result).toBe(null);
  }
});
