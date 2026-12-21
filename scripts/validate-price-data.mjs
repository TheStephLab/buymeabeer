import { readFile } from "node:fs/promises";
import {
  findFutureDates,
  findStaleZones,
  maximumObservationAgeMonths,
  parsePriceDataset,
} from "../src/domain/pricing.ts";

// Usage: validate-price-data.mjs [--horizon-days=N] [--require-fresh]
// Structural and future-date problems always fail. Stale observations only
// warn unless --require-fresh is set, so ageing data never blocks a deploy.
const argumentsList = process.argv.slice(2);
const horizonArgument = argumentsList.find((argument) =>
  argument.startsWith("--horizon-days="),
);
const horizonDays = horizonArgument
  ? Number(horizonArgument.slice("--horizon-days=".length))
  : 0;
const requireFresh = argumentsList.includes("--require-fresh");

function report(level, message) {
  const output =
    process.env.GITHUB_ACTIONS === "true" ? `::${level}::${message}` : message;
  if (level === "error") {
    console.error(output);
  } else {
    console.warn(output);
  }
}

if (!Number.isSafeInteger(horizonDays) || horizonDays < 0) {
  report("error", "Price validation horizon must be a non-negative integer.");
  process.exitCode = 1;
} else {
  const today = new Date();
  const horizonDate = new Date(today);
  horizonDate.setUTCDate(horizonDate.getUTCDate() + horizonDays);

  const datasetUrl = new URL(
    "../src/data/uk-beer-prices.json",
    import.meta.url,
  );
  const rawDataset = JSON.parse(await readFile(datasetUrl, "utf8"));

  try {
    const dataset = parsePriceDataset(rawDataset);
    const futureDates = findFutureDates(dataset, today);
    const staleZones = findStaleZones(dataset, horizonDate);

    if (futureDates.length > 0) {
      report("error", `Price data has future dates: ${futureDates.join(" ")}`);
      process.exitCode = 1;
    }

    if (staleZones.length > 0) {
      const when =
        horizonDays === 0
          ? "are older"
          : `will be older within ${horizonDays} days`;
      const message = `${staleZones.length} price observation(s) ${when} than ${maximumObservationAgeMonths} months: ${staleZones
        .map((zone) => `${zone.id} (${zone.observedAt})`)
        .join(
          ", ",
        )}. The site keeps working and labels them as possibly out of date; refresh them from a dated source.`;
      if (requireFresh) {
        report("error", message);
        process.exitCode = 1;
      } else {
        report("warning", message);
      }
    } else if (futureDates.length === 0) {
      console.log(
        horizonDays === 0
          ? "Price data is valid and current."
          : `Price data is valid and stays current for at least ${horizonDays} days.`,
      );
    }
  } catch (error) {
    report(
      "error",
      `Price data validation failed. ${error instanceof Error ? error.message : error}`,
    );
    process.exitCode = 1;
  }
}
