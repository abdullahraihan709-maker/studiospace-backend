import express from "express";

import cors from "cors";

import "dotenv/config";

import cookieParser from "cookie-parser";

const app = express();
const PORT = process.env.PORT || 8000;


app.use(cors());
app.use(cookieParser());
app.use(express.json());


app.get("/", (req, res) => {
  res.send({ message: "Server is running fine!" });
});


app.listen(PORT, () => {
  console.log(`Server is running at ${PORT}`);
});


export default app;