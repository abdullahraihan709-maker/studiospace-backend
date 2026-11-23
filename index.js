import express from "express";

import cors from "cors";

import "dotenv/config";

import cookieParser from "cookie-parser";

import { MongoClient } from "mongodb";

import { createRemoteJWKSet, jwtVerify } from "jose";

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


// ---------------------------------------------------------------------------
//* 3. Global middleware
// ---------------------------------------------------------------------------
// credentials: true is required so browsers send/receive HTTPOnly cookies cross-origin
app.use(
  cors({
    origin: process.env.CLIENT_URL,
    credentials: true,
  }),
);
app.use(cookieParser());
app.use(express.json());


// ---------------------------------------------------------------------------
//* 4. Database connection + collection handles
// ---------------------------------------------------------------------------
const mongoClient = await connectToMongoDB();
const db = mongoClient.db("studiospace");

const studiosCollection = db.collection("studios");
const bookingCollection = db.collection("bookings");



// ---------------------------------------------------------------------------
//* 5. Authentication middleware (HTTPOnly Cookie + Bearer fallback)
// ---------------------------------------------------------------------------
const JWKS = createRemoteJWKSet(
  new URL(`${process.env.CLIENT_URL}/api/auth/jwks`),
);

const extractToken = (req) => {
  // Check common HTTPOnly cookie names first
  if (req.cookies) {
    const cookieToken =
      req.cookies.token ||
      req.cookies.jwt ||
      req.cookies["better-auth.session_token"] ||
      req.cookies["auth_token"];
    if (cookieToken) return cookieToken;
  }

  // Optional fallback to Authorization: Bearer <jwt>
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const bearerToken = authHeader.split(" ")[1];
    if (bearerToken) return bearerToken;
  }

  return null;
};

const verifyToken = async (req, res, next) => {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).send({ msg: "Unauthorized!" });
  }

  try {
    const { payload } = await jwtVerify(token, JWKS);
    req.user = payload;
    next();
  } catch (error) {
    return res.status(401).send({ msg: "Unauthorized!" });
  }
};

// Helper to safely validate MongoDB ObjectIds
const parseObjectId = (id) => {
  if (!ObjectId.isValid(id)) return null;
  return new ObjectId(id);
};

// Helper to normalize start/end times into Date objects
const parseTimeRange = (startTime, endTime) => {
  const start = new Date(startTime);
  const end = new Date(endTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }
  if (end <= start) {
    return { invalidRange: true };
  }
  return { start, end };
};



app.get("/", (req, res) => {
  res.send({ message: "Server is running fine!" });
});


app.listen(PORT, () => {
  console.log(`Server is running at ${PORT}`);
});


export default app;