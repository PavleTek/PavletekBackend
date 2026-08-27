const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");

const { startScheduler, stopScheduler } = require("./scheduler");
const prisma = require("./lib/prisma");

const authRouter = require("./routers/authRouter");
const publicRouter = require("./routers/publicRouter");
const adminRouter = require("./routers/adminRouter");
const emailRouter = require("./routers/emailRouter");
const domainRouter = require("./routers/domainRouter");
const mantenedoresRouter = require("./routers/mantenedoresRouter");
const contactRouter = require("./routers/contactRouter");
const companyRouter = require("./routers/companyRouter");
const bankAccountRouter = require("./routers/bankAccountRouter");
const invoiceRouter = require("./routers/invoiceRouter");
const calendarRouter = require("./routers/calendarRouter");
const strideDocRouter = require("./routers/strideDocRouter");
const quoteInquiryRouter = require("./routers/quoteInquiryRouter");
const meetingRequestRouter = require("./routers/meetingRequestRouter");
const vectorizeRouter = require("./routers/vectorizeRouter");

dotenv.config();
const app = express();

const envOrigins = process.env.CORS_ORIGIN || "";
const allowedOrigins = envOrigins
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

// CORS setup — must be FIRST
const corsOptions = {
  // origin: (origin, callback) => {
  //   if (
  //     allowedOrigins.length === 0 || // no origins configured
  //     !origin || // non-browser request
  //     allowedOrigins.includes(origin)
  //   ) {
  //     callback(null, true);
  //   } else {
  //     callback(new Error("Not allowed by CORS"));
  //   }
  // },
  origin: (_, callback) => {
    callback(null, true)
    return
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
// Increase body parser limit to handle large payloads (100MB)
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ limit: '100mb', extended: true }));

app.get("/", (req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("OK");
});

// Routers after CORS
app.use("/api/auth", authRouter);
app.use("/api/public", publicRouter);
app.use("/api/admin", adminRouter);
app.use("/api/admin", emailRouter);
app.use("/api/admin", domainRouter);
app.use("/api/admin", mantenedoresRouter);
app.use("/api/admin", contactRouter);
app.use("/api/admin", companyRouter);
app.use("/api/admin", bankAccountRouter);
app.use("/api/admin", invoiceRouter);
app.use("/api/admin", calendarRouter);
app.use("/api/admin", strideDocRouter);
app.use("/api/admin", quoteInquiryRouter);
app.use("/api/admin", meetingRequestRouter);
app.use("/api/tools", vectorizeRouter);

const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`server running on ${PORT}`);
  startScheduler();
});

function shutdown() {
  console.log("Shutting down...");
  stopScheduler();
  server.close(() => {
    prisma
      .$disconnect()
      .then(() => {
        console.log("Disconnected from database. Goodbye.");
        process.exit(0);
      })
      .catch((err) => {
        console.error("Error disconnecting:", err);
        process.exit(1);
      });
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
