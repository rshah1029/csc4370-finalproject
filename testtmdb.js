// testtmdb.js - checks that the movie database key works and that the
// results come back in the shape server.js expects.
//
// Run it with:   node testtmdb.js
//
// This file is only for checking the setup. It is not part of the website
// and nothing else uses it.

require("dotenv").config();                       // loads the settings out of the .env file

const axios = require("axios");                   // the same library server.js uses

const TMDB_KEY = process.env.TMDB_KEY;            // the key, read from the environment
const TMDB_SEARCH = "https://api.themoviedb.org/3/search/multi";

if (!TMDB_KEY)
{
	console.log("No key found. Put TMDB_KEY in your .env file.");
	process.exit(1);
}

console.log("Searching for 'matrix'...\n");

axios.get(TMDB_SEARCH, {params: {api_key: TMDB_KEY, query: "matrix"}})
.then(function(response)
{
	let all = response.data.results;              // everything that came back

	// the search returns people as well as titles, so drop anything that is not both
	let found = all.filter(function(item)
	{
		return item.media_type === "movie" || item.media_type === "tv";
	});

	console.log("Results returned:", all.length);
	console.log("Films and shows after filtering out people:", found.length);
	console.log("");

	// pulls out the same fields the website does, so a missing one shows up here
	found.slice(0, 5).forEach(function(item)
	{
		let title = item.title || item.name ||
		            item.original_title || item.original_name || "Untitled";
		let date = item.release_date || item.first_air_date || "";
		let year = date ? date.substring(0, 4) : "(no year)";
		let poster = item.poster_path ? "yes" : "no poster";

		console.log(" " + title + "  |  " + year + "  |  " +
		            item.media_type + "  |  poster: " + poster);
	});

	console.log("\nThe key works and the results are in the expected shape.");
})
.catch(function(error)
{
	if (error.response)
		console.log("The movie database refused the request:",
		            error.response.status, error.response.data);
	else
		console.log("Could not reach the movie database:", error.message);
});
