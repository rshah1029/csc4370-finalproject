require("dotenv").config();                       // loads the settings out of the .env file

const express = require("express");               // imports the express module
const crypt = require("crypto");                  // built in module used to scramble passwords
const app = express();                            // creates the express application object
const session = require("express-session");       // lets the server remember a logged in user
const cookieParser = require("cookie-parser");    // reads the cookie that holds the session id
const axios = require("axios");                   // used to call the movie database website

app.use(express.urlencoded({ extended: true }));  // lets express read data sent from a form
app.use(express.static("public"));                // serves the html and css out of the public folder
app.use(cookieParser());                          // turns on the cookie reader

// sets up the sessions, which is how the site remembers who is logged in
app.use(session({
	secret: process.env.SESSION_SECRET,           // signs the session id cookie
	resave: false,                                // does not resave a session that has not changed
	saveUninitialized: false,                     // does not store empty sessions
	cookie: {
		maxAge: 60000 * 60,                       // the session lasts one hour
		httpOnly: true,                           // javascript in the browser cannot read the cookie
		secure: false                             // would be true if the site used https
	}
}));

const mysql = require("mysql2");                  // the mysql2 database driver
const pass = process.env.ROOTPASS;                // reads the password from an environment variable
const conn = mysql.createConnection(              // the details node uses to reach mysql
{host:"localhost", user:"root", password:pass, database:"movietracker", port:3306});

// settings used whenever a password is hashed
const hashRounds = 100;                           // how many times the hash is repeated
const hashLength = 64;                            // how many bytes long the hash should be
const salt = "salt";                              // extra text mixed into every password

// settings for the movie database the site searches
const TMDB_KEY = process.env.TMDB_KEY;            // the api key, kept out of the code
const TMDB_SEARCH = "https://api.themoviedb.org/3/search/multi";  // the address searches go to
const TMDB_IMAGE = "https://image.tmdb.org/t/p/w200";             // the start of every poster address

// the three states an entry can be in
const STATUSES = ["Watchlist", "Watching", "Finished"];

// checks the .env file was filled in, so a missing setting gives a clear
// message at startup instead of a confusing error later on
["ROOTPASS", "SESSION_SECRET", "TMDB_KEY"].forEach(function(name)
{
	if (process.env[name] === undefined)
		console.log("Warning: " + name + " is not set. Check your .env file.");
});

conn.connect(function(err)                        // opens the connection to the database
{
	if(err)
		console.log("Couldnt connect to MySQL", err);   // prints the reason it failed
	else
		console.log("Database connection established"); // prints on success
});


/* ============================================================
   HELPER FUNCTIONS
   Small jobs that several pages below all need.
   ============================================================ */

// turns characters like < and > into harmless text so that something typed
// into a form cannot be treated as html when it is printed back out
function escapeHtml(text)
{
	if (text === null || text === undefined)      // nothing to escape
		return "";

	return String(text)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}


// builds a whole page, so every page gets the same banner, menu and footer.
// user is the logged in user or null, and content is the middle of the page.
function page(title, user, content)
{
	let menu;                                     // the links shown in the menu bar

	if (user)                                     // a logged in user gets the real menu
		menu = '<a href="/mylist">My List</a>' +
		       '<a href="/search">Add a Title</a>' +
		       '<a href="/profile">Profile</a>' +
		       '<a href="/logout">Logout</a>';
	else                                          // a visitor only gets the public pages
		menu = '<a href="/index.html">Home</a>' +
		       '<a href="/login.html">Login</a>' +
		       '<a href="/register.html">Register</a>';

	return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title>Reel Log - ${escapeHtml(title)}</title>

	<!-- loads the typeface the whole site uses -->
	<link rel="preconnect" href="https://fonts.googleapis.com">
	<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
	<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet">

	<link rel="stylesheet" type="text/css" href="/styles.css">
</head>
<body>
	<div id="container">

		<div id="topbar">
			<a href="${user ? "/mylist" : "/index.html"}" class="logo">Reel<span>Log</span></a>
			<div id="navigation">${menu}</div>
		</div>

		${content}

		<div id="footer">
			<p>Reel Log &middot; CSC 4370 final project</p>
		</div>

	</div>
</body>
</html>`;
}


// turns a status into the css class name that colours it, for example
// "Watchlist" becomes "s-watchlist"
function statusClass(status)
{
	return "s-" + String(status).toLowerCase();
}


// stops anyone who is not logged in from reaching a page. express runs this
// before the page itself, and the page only runs if next() is called.
function requireLogin(req, res, next)
{
	if (!req.session.user)                        // nothing in the session means nobody is logged in
	{
		res.send(page("Login needed", null,
			'<div class="panel narrow">' +
			'<h2>Login needed</h2>' +
			'<p>You have to be logged in to see that page.</p>' +
			'<p class="dim"><a href="/login.html">Log in</a> or ' +
			'<a href="/register.html">register</a> to continue.</p>' +
			'</div>'));
	}
	else
		next();                                   // lets express carry on to the page
}


// builds the poster picture. when a title has no poster the frame is left
// empty, and its own background colour shows through instead.
function posterImg(posterPath, title)
{
	if (!posterPath)
		return "";

	return '<img src="' + TMDB_IMAGE + escapeHtml(posterPath) +
	       '" alt="Poster for ' + escapeHtml(title) + '">';
}


/* ============================================================
   ACCOUNT PAGES
   Registering, logging in, the profile and logging out.
   ============================================================ */

// runs when the register form is submitted
app.post("/register", function(req, res)
{
	let username = req.body.username;             // the username typed into the form
	let email = req.body.email;                   // the email typed into the form
	let plainPass = req.body.password;            // the password typed into the form

	// scramble the password so the real one is never stored in the database
	let hashedPass = crypt.pbkdf2Sync(plainPass, salt, hashRounds, hashLength, 'sha512').toString('hex');

	// the question marks get filled in by the values in the array below
	let sql = "insert into users (username, email, password) values (?,?,?)";

	conn.query(sql, [username, email, hashedPass], function(err, result)
	{
		if (err)                                  // usually means the username or email is taken
		{
			res.send(page("Register", null,
				'<div class="panel narrow">' +
				'<h2>That did not work</h2>' +
				'<p class="error">That username or email is already taken.</p>' +
				'<p class="dim"><a href="/register.html">Try again</a> here.</p>' +
				'</div>'));
		}
		else
		{
			res.send(page("Registered", null,
				'<div class="panel narrow">' +
				'<h2>You are registered</h2>' +
				'<p class="good">Welcome, ' + escapeHtml(username) + '.</p>' +
				'<p class="dim"><a href="/login.html">Log in</a> to start your list.</p>' +
				'</div>'));
		}
	});
});


// runs when the login form is submitted
app.post("/login", function(req, res)
{
	let username = req.body.username;             // the username typed into the form
	let plainPass = req.body.password;            // the password typed into the form

	// hash it the same way as before so it can be compared with the stored one
	let hashedPass = crypt.pbkdf2Sync(plainPass, salt, hashRounds, hashLength, 'sha512').toString('hex');

	// look for a row where the username and the hashed password both match
	let sql = "select * from users where username=? and password=?";

	conn.query(sql, [username, hashedPass], function(err, result)
	{
		if(err)
		{
			res.send(page("Login", null,
				'<div class="panel narrow"><h2>Something went wrong</h2>' +
				'<p class="error">The database could not be reached.</p></div>'));
		}
		else if (result.length === 0)             // nothing matched, so the details were wrong
		{
			res.send(page("Login", null,
				'<div class="panel narrow">' +
				'<h2>Login failed</h2>' +
				'<p class="error">The login credentials were incorrect.</p>' +
				'<p class="dim"><a href="/login.html">Try again</a> here.</p>' +
				'</div>'));
		}
		else                                      // a row came back, so the login worked
		{
			// save the user in the session so the other pages know who is logged in
			req.session.user = {
				user_id: result[0].user_id,
				username: result[0].username,
				email: result[0].email
			};

			res.send(page("Logged in", req.session.user,
				'<div class="panel narrow">' +
				'<h2>You have logged in successfully</h2>' +
				'<p class="good">Welcome back, ' + escapeHtml(username) + '.</p>' +
				'<p class="dim">Go to <a href="/mylist">My List</a> or ' +
				'<a href="/search">add a title</a>.</p>' +
				'</div>'));
		}
	});
});


// shows the logged in user their own details
app.get("/profile", requireLogin, function(req, res)
{
	let user = req.session.user;                  // the user saved in the session

	// counts how many entries the user has, so the profile has something to show
	let sql = "select status, count(*) as total from watchlist where user_id=? group by status";

	conn.query(sql, [user.user_id], function(err, rows)
	{
		// turns the rows from the database into a lookup, so a status with
		// no entries still shows a zero rather than being left out
		let totals = {};
		if (!err)
		{
			rows.forEach(function(row) { totals[row.status] = row.total; });
		}

		let counts = "";                          // one box per status
		STATUSES.forEach(function(s)
		{
			counts += '<div class="stat">' +
			          '<div class="num num-' + s.toLowerCase() + '">' +
			          (totals[s] || 0) + '</div>' +
			          '<div class="lbl">' + s + '</div>' +
			          '</div>';
		});

		res.send(page("Profile", user,
			'<h1>' + escapeHtml(user.username) + '</h1>' +
			'<p class="subhead">' + escapeHtml(user.email) + '</p>' +

			'<div class="panel">' +
				'<h2>Your list</h2>' +
				'<div class="stats">' + counts + '</div>' +
			'</div>' +

			'<div class="panel">' +
				'<h2>Account</h2>' +
				'<p class="dim">Signed in as ' + escapeHtml(user.username) + '.</p>' +
				'<p><a href="/logout">Logout</a></p>' +
			'</div>'));
	});
});


// throws the session away so the user is logged out
app.get("/logout", function(req, res)
{
	req.session.destroy(function(err)             // deletes everything stored in the session
	{
		if (err)
			res.send("Error logging out");
		else
		{
			res.send(page("Logged out", null,
				'<div class="panel narrow">' +
				'<h2>Logged out</h2>' +
				'<p class="good">You have been logged out successfully.</p>' +
				'<p class="dim"><a href="/login.html">Log in</a> again here.</p>' +
				'</div>'));
		}
	});
});


/* ============================================================
   READ
   Shows the user everything on their list.
   ============================================================ */

app.get("/mylist", requireLogin, function(req, res)
{
	let user = req.session.user;                  // the user saved in the session
	let filter = req.query.status;                // which status to show, from the web address

	let sql = "select * from watchlist where user_id=?";   // only this user's rows
	let values = [user.user_id];

	if (STATUSES.includes(filter))                // only filter if it is a real status
	{
		sql += " and status=?";
		values.push(filter);
	}

	sql += " order by created_at desc";           // newest entries at the top

	conn.query(sql, values, function(err, rows)
	{
		if (err)
		{
			res.send(page("My List", user,
				'<div class="panel"><h2>Something went wrong</h2>' +
				'<p class="error">Your list could not be loaded.</p></div>'));
			return;
		}

		// the row of links that filter the list by status, with whichever
		// one is being shown marked so the user can see where they are
		let tabs = '<a href="/mylist"' +
		           (STATUSES.includes(filter) ? '' : ' class="current"') + '>All</a>';

		STATUSES.forEach(function(s)
		{
			tabs += '<a href="/mylist?status=' + encodeURIComponent(s) + '"' +
			        (s === filter ? ' class="current"' : '') + '>' + s + '</a>';
		});

		let cards = "";                           // every entry, built up one at a time

		if (rows.length === 0)
		{
			cards = '<div class="empty">' +
			        '<p>Nothing on your list yet.</p>' +
			        '<p><a href="/search">Search for something</a> to add it.</p>' +
			        '</div>';
		}
		else
		{
			rows.forEach(function(row)
			{
				// only show the score if the user has given one
				let score = "";
				if (row.rating)
					score = '<span class="rating-badge">' + row.rating + '</span>';

				// the notes are shown when hovering, since there is no room on a card
				let hover = row.notes ? escapeHtml(row.notes) : escapeHtml(row.overview || "");

				cards +=
					'<div class="poster-card">' +
						// the whole poster is a link through to the edit page
						'<a href="/edit/' + row.entry_id + '" class="poster-frame" ' +
						'title="' + hover.substring(0, 200) + '">' +
							posterImg(row.poster_path, row.title) +
							score +
							'<span class="status-strip ' + statusClass(row.status) + '"></span>' +
						'</a>' +
						'<h3>' + escapeHtml(row.title) + '</h3>' +
						'<p class="meta">' + escapeHtml(row.year || "Year unknown") +
						' &middot; ' + (row.media_type === "tv" ? "TV" : "Film") + '</p>' +
						'<p class="status-label ' + statusClass(row.status) + '">' +
						escapeHtml(row.status) + '</p>' +
						'<div class="card-actions">' +
							'<a href="/edit/' + row.entry_id + '">Edit</a>' +
							// deleting uses a form so it is a POST, not a plain link
							'<form action="/delete/' + row.entry_id + '" method="POST">' +
								'<button type="submit">Delete</button>' +
							'</form>' +
						'</div>' +
					'</div>';
			});

			cards = '<div class="grid">' + cards + '</div>';
		}

		res.send(page("My List", user,
			'<h1>My List</h1>' +
			'<p class="subhead">' + rows.length +
			(rows.length === 1 ? " title" : " titles") + '</p>' +
			'<div class="filters">' + tabs + '</div>' +
			cards));
	});
});


/* ============================================================
   CREATE
   Searching the movie database and adding a title to the list.
   ============================================================ */

app.get("/search", requireLogin, function(req, res)
{
	let user = req.session.user;                  // the user saved in the session
	let query = req.query.q;                      // what was typed into the search box

	// the search box itself, shown at the top of the page either way
	let searchBox =
		'<h1>Add a Title</h1>' +
		'<p class="subhead">Search for any film or show and add it to your list.</p>' +
		'<form action="/search" method="GET" class="searchbar">' +
			'<input type="search" name="q" placeholder="Search for a film or show" ' +
			'value="' + escapeHtml(query) + '" required>' +
			'<button type="submit">Search</button>' +
		'</form>' +
		'<div style="height:30px"></div>';

	if (!query)                                   // the page was opened without a search
	{
		res.send(page("Add a Title", user, searchBox));
		return;
	}

	if (!TMDB_KEY)                                // the api key was never set
	{
		res.send(page("Add a Title", user, searchBox +
			'<div class="panel"><p class="error">The movie database key is missing. ' +
			'Start the server with TMDB_KEY set.</p></div>'));
		return;
	}

	// asks the movie database for anything matching what the user typed
	axios.get(TMDB_SEARCH, {params: {api_key: TMDB_KEY, query: query}})
	.then(function(response)
	{
		// the search returns people as well as titles, so drop anything that is not both
		let found = response.data.results.filter(function(item)
		{
			return item.media_type === "movie" || item.media_type === "tv";
		});

		let cards = "";                           // every result, built up one at a time

		if (found.length === 0)
		{
			cards = '<div class="empty"><p>Nothing found for "' +
			        escapeHtml(query) + '".</p></div>';
		}
		else
		{
			found.forEach(function(item)
			{
				// films and shows use different field names for the same things,
				// so each one falls back through every name it might come under
				let title = item.title || item.name ||
				            item.original_title || item.original_name || "Untitled";
				let date = item.release_date || item.first_air_date || "";
				let year = date ? date.substring(0, 4) : "";
				let overview = item.overview || "";

				// builds the dropdown of the three statuses
				let options = "";
				STATUSES.forEach(function(s)
				{
					options += '<option value="' + s + '">' + s + '</option>';
				});

				// each result gets its own little form that posts to /add
				cards +=
					'<div class="poster-card">' +
						'<div class="poster-frame" title="' +
						escapeHtml(overview).substring(0, 200) + '">' +
							posterImg(item.poster_path, title) +
						'</div>' +
						'<h3>' + escapeHtml(title) + '</h3>' +
						'<p class="meta">' + escapeHtml(year || "Year unknown") +
						' &middot; ' + (item.media_type === "tv" ? "TV" : "Film") + '</p>' +
						'<form action="/add" method="POST" class="add-form">' +
							// these carry the details across without a second search
							'<input type="hidden" name="tmdb_id" value="' + item.id + '">' +
							'<input type="hidden" name="title" value="' + escapeHtml(title) + '">' +
							'<input type="hidden" name="media_type" value="' + escapeHtml(item.media_type) + '">' +
							'<input type="hidden" name="year" value="' + escapeHtml(year) + '">' +
							'<input type="hidden" name="poster_path" value="' + escapeHtml(item.poster_path || "") + '">' +
							'<input type="hidden" name="overview" value="' + escapeHtml(overview) + '">' +
							'<select name="status">' + options + '</select>' +
							'<button type="submit">Add</button>' +
						'</form>' +
					'</div>';
			});

			cards = '<div class="grid">' + cards + '</div>';
		}

		res.send(page("Add a Title", user, searchBox + cards));
	})
	.catch(function(error)
	{
		console.log("Movie database search failed", error.message);

		res.send(page("Add a Title", user, searchBox +
			'<div class="panel"><p class="error">The search could not be completed. ' +
			'Check the api key and your internet connection.</p></div>'));
	});
});


// saves a title the user picked out of the search results
app.post("/add", requireLogin, function(req, res)
{
	let user = req.session.user;                  // the user saved in the session

	// the status comes from which of the three buttons was clicked
	let status = STATUSES.includes(req.body.status) ? req.body.status : "Watchlist";

	let sql = "insert into watchlist " +
	          "(user_id, tmdb_id, title, media_type, year, poster_path, overview, status) " +
	          "values (?,?,?,?,?,?,?,?)";

	let values = [user.user_id, req.body.tmdb_id, req.body.title, req.body.media_type,
	              req.body.year, req.body.poster_path, req.body.overview, status];

	conn.query(sql, values, function(err, result)
	{
		if (err)
		{
			console.log("Could not add the entry", err);

			res.send(page("Add a Title", user,
				'<div class="panel"><h2>That did not work</h2>' +
				'<p class="error">The title could not be added.</p>' +
				'<p class="dim"><a href="/search">Back to search</a></p></div>'));
		}
		else
			res.redirect("/mylist");              // sends the user straight to their list
	});
});


/* ============================================================
   UPDATE
   Changing the status, rating and notes on an entry.
   ============================================================ */

// shows the form with the entry's current details already filled in
app.get("/edit/:id", requireLogin, function(req, res)
{
	let user = req.session.user;                  // the user saved in the session

	// the user_id in the query stops someone editing another person's entry
	let sql = "select * from watchlist where entry_id=? and user_id=?";

	conn.query(sql, [req.params.id, user.user_id], function(err, rows)
	{
		if (err || rows.length === 0)             // no such entry, or it is not theirs
		{
			res.send(page("Edit", user,
				'<div class="panel"><h2>Not found</h2>' +
				'<p class="error">That entry does not exist on your list.</p>' +
				'<p class="dim"><a href="/mylist">Back to my list</a></p></div>'));
			return;
		}

		let row = rows[0];                        // the entry being edited

		// builds the dropdown, marking the entry's current status as selected
		let options = "";
		STATUSES.forEach(function(s)
		{
			let selected = (s === row.status) ? " selected" : "";
			options += '<option value="' + s + '"' + selected + '>' + s + '</option>';
		});

		res.send(page("Edit", user,
			'<h1>' + escapeHtml(row.title) + '</h1>' +
			'<p class="subhead">' + escapeHtml(row.year || "Year unknown") +
			' &middot; ' + (row.media_type === "tv" ? "TV show" : "Film") + '</p>' +

			'<div class="detail">' +

				// the poster on the left
				'<div class="poster-frame">' +
					posterImg(row.poster_path, row.title) +
					'<span class="status-strip ' + statusClass(row.status) + '"></span>' +
				'</div>' +

				// the form on the right
				'<div class="panel">' +
					'<h2>Edit this entry</h2>' +
					'<form action="/edit/' + row.entry_id + '" method="POST">' +
						'<label for="status">Status</label>' +
						'<select name="status" id="status">' + options + '</select>' +
						'<label for="rating">Rating out of 10 (blank for none)</label>' +
						'<input type="number" name="rating" id="rating" min="1" max="10" ' +
						'value="' + (row.rating || "") + '">' +
						'<label for="notes">Notes</label>' +
						'<textarea name="notes" id="notes" ' +
						'placeholder="What did you think of it?">' +
						escapeHtml(row.notes) + '</textarea>' +
						'<input type="submit" value="Save changes">' +
					'</form>' +
					'<p class="dim" style="margin-top:16px">' +
					'<a href="/mylist">Cancel and go back</a></p>' +
				'</div>' +

			'</div>'));
	});
});


// saves the changes made on the edit form
app.post("/edit/:id", requireLogin, function(req, res)
{
	let user = req.session.user;                  // the user saved in the session

	// only keep a real status, and turn a blank rating into nothing rather than zero
	let status = STATUSES.includes(req.body.status) ? req.body.status : "Watchlist";
	let rating = req.body.rating ? Number(req.body.rating) : null;

	// the user_id in the query stops someone editing another person's entry
	let sql = "update watchlist set status=?, rating=?, notes=? where entry_id=? and user_id=?";

	conn.query(sql, [status, rating, req.body.notes, req.params.id, user.user_id],
	function(err, result)
	{
		if (err)
		{
			console.log("Could not update the entry", err);

			res.send(page("Edit", user,
				'<div class="panel"><h2>That did not work</h2>' +
				'<p class="error">The changes could not be saved.</p>' +
				'<p class="dim"><a href="/mylist">Back to my list</a></p></div>'));
		}
		else
			res.redirect("/mylist");              // sends the user back to the updated list
	});
});


/* ============================================================
   DELETE
   Removing an entry from the list.
   ============================================================ */

app.post("/delete/:id", requireLogin, function(req, res)
{
	let user = req.session.user;                  // the user saved in the session

	// the user_id in the query stops someone deleting another person's entry
	let sql = "delete from watchlist where entry_id=? and user_id=?";

	conn.query(sql, [req.params.id, user.user_id], function(err, result)
	{
		if (err)
		{
			console.log("Could not delete the entry", err);

			res.send(page("Delete", user,
				'<div class="panel"><h2>That did not work</h2>' +
				'<p class="error">The entry could not be deleted.</p>' +
				'<p class="dim"><a href="/mylist">Back to my list</a></p></div>'));
		}
		else
			res.redirect("/mylist");              // sends the user back to the shorter list
	});
});


app.listen(3000);                                 // starts the server on port 3000
