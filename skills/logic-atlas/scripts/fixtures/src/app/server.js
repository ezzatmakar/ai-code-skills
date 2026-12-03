// A tiny fixture source file. validate-map fixtures cite its lines.
const express = require("express");
const app = express();

app.post("/notes", (req, res) => {
  db.insert("notes", { body: req.body.text, status: "draft" });
  db.update("notes", { status: "published" });
  res.status(201).end();
});
