import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Monthly credits (shop rent and the like) post on their day. Runs at 6:00 UTC, early morning Eastern.
crons.daily("post monthly credits", { hourUTC: 6, minuteUTC: 0 }, internal.credits.postDue);

export default crons;
