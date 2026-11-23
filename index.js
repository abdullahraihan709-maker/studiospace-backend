import express from "express";

import cors from "cors";

import "dotenv/config";

import cookieParser from "cookie-parser";

import { MongoClient } from "mongodb";

// ---------------------------------------------------------------------------
//* 2. App + server configuration
// ---------------------------------------------------------------------------

const app = express();
const PORT = process.env.PORT || 8000;


if (!process.env.MONGODB_URI) {
  throw new Error("Missing MONGODB_URI environment variable.");
}

if (!process.env.CLIENT_URL) {
  throw new Error("Missing CLIENT_URL environment variable.");
}

const client = new MongoClient(process.env.MONGODB_URI);

export async function connectToMongoDB() {
  await client.connect();
  console.log("You successfully connected to MongoDB!");
  return client;
}



app.use(cors());
app.use(cookieParser());
app.use(express.json());


// ---------------------------------------------------------------------------
//* 4. Database connection + collection handles
// ---------------------------------------------------------------------------
const mongoClient = await connectToMongoDB();
const db = mongoClient.db("studiospace");

const studiosCollection = db.collection("studios");
const bookingCollection = db.collection("bookings");



app.get("/", (req, res) => {
  res.send({ message: "Server is running fine!" });
});


app.listen(PORT, () => {
  console.log(`Server is running at ${PORT}`);
});


export default app;