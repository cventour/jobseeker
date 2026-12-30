import { installFatalErrorHandlers } from "../src/fatal-errors.js";

installFatalErrorHandlers();

const kind = process.argv[2];
if (kind === "reject") {
  Promise.reject(new Error("outside sweep"));
} else if (kind === "throw") {
  setTimeout(() => {
    throw new Error("outside sweep");
  }, 10);
} else {
  process.exit(2);
}

setTimeout(() => process.exit(0), 2000);
