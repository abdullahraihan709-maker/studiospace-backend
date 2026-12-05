import express from "express";

import cors from "cors";

import "dotenv/config";

import cookieParser from "cookie-parser";

import { MongoClient, ObjectId } from "mongodb";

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
const wishlistCollection = db.collection("wishlist");



// ---------------------------------------------------------------------------
//* 5. Authentication middleware (HTTPOnly Cookie + Bearer fallback)
// ---------------------------------------------------------------------------
const JWKS = createRemoteJWKSet(
  new URL(`${process.env.CLIENT_URL}/api/auth/jwks`),
);

const extractToken = (req) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const bearerToken = authHeader.slice(7).replace(/\s+/g, "").trim();
    if (bearerToken) return bearerToken;
  }
  // Check HTTPOnly cookie names first. Better Auth stores its JWT cookie cache
  // under "better-auth.session_data" (signed with the same JWKS keys), so it can
  // be verified by jwtVerify below just like a Bearer token.
  if (req.cookies) {
    const cookieToken =
      req.cookies.token ||
      req.cookies.jwt ||
      req.cookies["better-auth.session_data"] ||
      req.cookies["better-auth.session_token"] ||
      req.cookies["auth_token"];
    if (cookieToken) return cookieToken;
  }

  return null;
};

const verifyToken = async (req, res, next) => {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).send({ msg: "Unauthorized! Missing token." });
  }

  try {
    const { payload } = await jwtVerify(token, JWKS);
    req.user = payload;
    next();
  } catch (error) {
    console.error("JWT verification failed:", error.message);
    return res.status(401).send({ msg: "Unauthorized! Invalid token." });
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



// ---------------------------------------------------------------------------
//* 6. Studio routes
// ---------------------------------------------------------------------------

// Create a new studio (/add-studio)
app.post("/add-studio", verifyToken, async (req, res) => {
  try {
    const { _id, ...studioData } = req.body;
    const newStudio = {
      ...studioData,
      createdAt: new Date(),
    };

    const result = await studiosCollection.insertOne(newStudio);
    res.status(201).send(result);
  } catch (error) {
    console.error("Error adding studio:", error);
    res.status(500).send({ msg: "Failed to add studio." });
  }
});

// Get all studios (supports optional ?category= and ?ownerEmail= filters)
app.get("/studios", async (req, res) => {
  try {
    const { category, ownerEmail } = req.query;
    const filter = {};

    if (category && category !== "All") {
      filter.category = category;
    }

    if (ownerEmail) {
      filter.ownerEmail = ownerEmail;
    }

    const result = await studiosCollection.find(filter).toArray();
    res.send(result);
  } catch (error) {
    console.error("Error fetching studios:", error);
    res.status(500).send({ msg: "Failed to fetch studios." });
  }
});

// Get 6 featured studios for the Home page
app.get("/featured-studio", async (req, res) => {
  try {
    const sortQuery =
      req.query.sort === "newest" ? { createdAt: -1 } : { rating: -1 };
    const result = await studiosCollection
      .find()
      .sort(sortQuery)
      .limit(6)
      .toArray();
    res.send(result);
  } catch (error) {
    console.error("Error fetching featured studios:", error);
    res.status(500).send({ msg: "Failed to fetch featured studios." });
  }
});

// Get studios owned by a specific user (/my-listings)
app.get("/my-listings/:email", verifyToken, async (req, res) => {
  try {
    const { email } = req.params;
    const result = await studiosCollection
      .find({ ownerEmail: email })
      .toArray();
    res.send(result);
  } catch (error) {
    console.error("Error fetching user listings:", error);
    res.status(500).send({ msg: "Failed to fetch user listings." });
  }
});

// Get single studio details by ID (/studios/[id])
app.get("/studios/:id", async (req, res) => {
  try {
    const objectId = parseObjectId(req.params.id);
    if (!objectId) {
      return res.status(400).send({ msg: "Invalid studio ID." });
    }

    const result = await studiosCollection.findOne({ _id: objectId });
    if (!result) {
      return res.status(404).send({ msg: "Studio not found." });
    }

    res.send(result);
  } catch (error) {
    console.error("Error fetching studio by ID:", error);
    res.status(500).send({ msg: "Failed to fetch studio details." });
  }
});

// Update studio by ID (/studios/edit/[id])
app.patch("/studios/:id", verifyToken, async (req, res) => {
  try {
    const objectId = parseObjectId(req.params.id);
    if (!objectId) {
      return res.status(400).send({ msg: "Invalid studio ID." });
    }

    const { _id, ...updateFields } = req.body;
    const result = await studiosCollection.updateOne(
      { _id: objectId },
      { $set: updateFields },
    );

    if (result.matchedCount === 0) {
      return res.status(404).send({ msg: "Studio not found." });
    }

    res.json(result);
  } catch (error) {
    console.error("Error updating studio:", error);
    res.status(500).send({ msg: "Failed to update studio." });
  }
});

// Delete studio by ID
app.delete("/studios/:id", verifyToken, async (req, res) => {
  try {
    const objectId = parseObjectId(req.params.id);
    if (!objectId) {
      return res.status(400).send({ msg: "Invalid studio ID." });
    }

    const result = await studiosCollection.deleteOne({ _id: objectId });
    if (result.deletedCount === 0) {
      return res.status(404).send({ msg: "Studio not found." });
    }

    res.json(result);
  } catch (error) {
    console.error("Error deleting studio:", error);
    res.status(500).send({ msg: "Failed to delete studio." });
  }
});



// ---------------------------------------------------------------------------
//* 7. Booking routes
// ---------------------------------------------------------------------------

// Create a booking with initial status "Pending" & prevent double-booking
// against existing "Confirmed" reservations for the same studio.
app.post("/booking", verifyToken, async (req, res) => {
  try {
    const { _id, studioId, startTime, endTime, ...bookingData } = req.body;

    if (!studioId || !startTime || !endTime) {
      return res.status(400).send({
        msg: "studioId, startTime, and endTime are required to create a booking.",
      });
    }

    const parsedRange = parseTimeRange(startTime, endTime);
    if (!parsedRange) {
      return res.status(400).send({
        msg: "Invalid startTime or endTime format.",
      });
    }
    if (parsedRange.invalidRange) {
      return res.status(400).send({
        msg: "endTime must be after startTime.",
      });
    }

    // Check against existing "Confirmed" bookings for the same studioId
    // Overlap condition: existing.startTime < newEnd AND existing.endTime > newStart
    const overlappingConfirmed = await bookingCollection.findOne({
      studioId: String(studioId),
      status: "Confirmed",
      startTime: { $lt: parsedRange.end },
      endTime: { $gt: parsedRange.start },
    });

    if (overlappingConfirmed) {
      return res.status(409).send({
        msg: "This time slot conflicts with an already confirmed booking for this studio.",
      });
    }

    const newBooking = {
      ...bookingData,
      studioId: String(studioId),
      startTime: parsedRange.start,
      endTime: parsedRange.end,
      status: "Pending",
      createdAt: new Date(),
    };

    const result = await bookingCollection.insertOne(newBooking);
    res.status(201).send(result);
  } catch (error) {
    console.error("Error creating booking:", error);
    res.status(500).send({ msg: "Failed to create booking." });
  }
});


// Get bookings for a user (/my-bookings)
app.get("/my-bookings/:email", verifyToken, async (req, res) => {
  try {
    const { email } = req.params;
    const result = await bookingCollection.find({ email }).toArray();
    res.send(result);
  } catch (error) {
    console.error("Error fetching bookings:", error);
    res.status(500).send({ msg: "Failed to fetch bookings." });
  }
});


// Confirm a pending booking, rechecking conflicts against Confirmed slots
app.patch("/my-bookings/:id/confirm", verifyToken, async (req, res) => {
  try {
    const objectId = parseObjectId(req.params.id);
    if (!objectId) {
      return res.status(400).send({ msg: "Invalid booking ID." });
    }

    const booking = await bookingCollection.findOne({
      _id: objectId,
      status: "Pending",
    });
    if (!booking) {
      return res
        .status(404)
        .send({ msg: "Pending booking not found or already updated." });
    }

    const parsedRange = parseTimeRange(booking.startTime, booking.endTime);
    if (!parsedRange || parsedRange.invalidRange) {
      return res.status(400).send({ msg: "Invalid stored booking time range." });
    }

    const overlappingConfirmed = await bookingCollection.findOne({
      _id: { $ne: objectId },
      studioId: String(booking.studioId),
      status: "Confirmed",
      startTime: { $lt: parsedRange.end },
      endTime: { $gt: parsedRange.start },
    });
    if (overlappingConfirmed) {
      return res.status(409).send({
        msg: "This time slot conflicts with an already confirmed booking for this studio.",
      });
    }

    const result = await bookingCollection.updateOne(
      { _id: objectId, status: "Pending" },
      { $set: { status: "Confirmed" } },
    );

    if (result.matchedCount === 0) {
      return res
        .status(404)
        .send({ msg: "Pending booking not found or already updated." });
    }

    res.json(result);
  } catch (error) {
    console.error("Error confirming booking:", error);
    res.status(500).send({ msg: "Failed to confirm booking." });
  }
});


// Cancel a pending booking (updates status to "Cancelled")
app.patch("/my-bookings/:id/cancel", verifyToken, async (req, res) => {
  try {
    const objectId = parseObjectId(req.params.id);
    if (!objectId) {
      return res.status(400).send({ msg: "Invalid booking ID." });
    }

    const result = await bookingCollection.updateOne(
      { _id: objectId, status: "Pending" },
      { $set: { status: "Cancelled" } },
    );

    if (result.matchedCount === 0) {
      return res
        .status(404)
        .send({ msg: "Pending booking not found or already updated." });
    }

    res.json(result);
  } catch (error) {
    console.error("Error cancelling booking:", error);
    res.status(500).send({ msg: "Failed to cancel booking." });
  }
});

// Delete a booking by ID
app.delete("/my-bookings/:id", verifyToken, async (req, res) => {
  try {
    const objectId = parseObjectId(req.params.id);
    if (!objectId) {
      return res.status(400).send({ msg: "Invalid booking ID." });
    }

    const result = await bookingCollection.deleteOne({ _id: objectId });
    if (result.deletedCount === 0) {
      return res.status(404).send({ msg: "Booking not found." });
    }

    res.send(result);
  } catch (error) {
    console.error("Error deleting booking:", error);
    res.status(500).send({ msg: "Failed to delete booking." });
  }
});



// ---------------------------------------------------------------------------
//* 8. Wishlist routes — MongoDB-backed saved studios
// ---------------------------------------------------------------------------

app.get("/wishlist/:email", verifyToken, async (req, res) => {
  try {
    const docs = await wishlistCollection
      .find({ email: req.params.email })
      .toArray();
    res.send(docs.map((doc) => String(doc.studioId)));
  } catch (error) {
    console.error("Error fetching wishlist:", error);
    res.status(500).send({ msg: "Failed to fetch wishlist." });
  }
});

app.post("/wishlist", verifyToken, async (req, res) => {
  try {
    const { email, studioId } = req.body;
    if (!email || !studioId) {
      return res.status(400).send({ msg: "email and studioId are required." });
    }

    await wishlistCollection.updateOne(
      { email, studioId: String(studioId) },
      {
        $setOnInsert: {
          email,
          studioId: String(studioId),
          createdAt: new Date(),
        },
      },
      { upsert: true },
    );
    res.status(201).send({ msg: "Studio saved to wishlist." });
  } catch (error) {
    console.error("Error saving wishlist item:", error);
    res.status(500).send({ msg: "Failed to save studio to wishlist." });
  }
});

app.post("/wishlist/remove", verifyToken, async (req, res) => {
  try {
    const { email, studioId } = req.body;
    if (!email || !studioId) {
      return res.status(400).send({ msg: "email and studioId are required." });
    }

    await wishlistCollection.deleteOne({ email, studioId: String(studioId) });
    res.send({ msg: "Studio removed from wishlist." });
  } catch (error) {
    console.error("Error removing wishlist item:", error);
    res.status(500).send({ msg: "Failed to remove studio from wishlist." });
  }
});

app.get("/", (req, res) => {
  res.send({ message: "Server is running fine!" });
});


app.listen(PORT, () => {
  console.log(`Server is running at ${PORT}`);
});


export default app;