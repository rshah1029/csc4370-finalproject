-- schema.sql - run this once in MySQL Workbench to set up the database

CREATE DATABASE IF NOT EXISTS movietracker;
USE movietracker;

-- table holding the site's user accounts (already created in an earlier assignment)
CREATE TABLE IF NOT EXISTS users (
  user_id    INT AUTO_INCREMENT PRIMARY KEY,      -- unique id for each user
  username   VARCHAR(50)  NOT NULL UNIQUE,        -- the name they log in with
  email      VARCHAR(100) NOT NULL UNIQUE,        -- their email address
  password   VARCHAR(255) NOT NULL,               -- their hashed password
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP  -- when the account was made
);

-- table holding every title a user has added to their list
CREATE TABLE IF NOT EXISTS watchlist (
  entry_id    INT AUTO_INCREMENT PRIMARY KEY,     -- unique id for each entry
  user_id     INT NOT NULL,                       -- which user the entry belongs to
  tmdb_id     INT,                                -- the id the movie database uses
  title       VARCHAR(200) NOT NULL,              -- the name of the movie or show
  media_type  VARCHAR(10)  NOT NULL,              -- either movie or tv
  year        VARCHAR(10),                        -- the year it came out
  poster_path VARCHAR(200),                       -- the part of the poster image address
  overview    TEXT,                               -- the short description
  status      VARCHAR(20)  NOT NULL,              -- Watchlist, Watching or Finished
  rating      INT,                                -- the user's score out of 10
  notes       TEXT,                               -- anything the user wants to write
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,-- when the entry was added

  -- ties each entry to a user, and removes the entries if the user is deleted
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);
