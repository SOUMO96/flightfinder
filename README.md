# FlightFinder

A flight search that fetches real Google Flights fares from its own server, links only to airlines and a short list of established agencies, and keeps no record of who searched.

- **Fares** come from Google Flights through SerpApi, with Google's own price insight: the price level, the usual range for the route and 60 days of price history.
- **Sellers**: the airline comes first, then verified agencies. Any other seller is named and counted but never linked.
- **Privacy**: no cookies, no storage, no analytics. The page is only allowed to talk to its own server, so your IP address never reaches a fare source.
- **The globe** is drawn from scratch on a canvas: real coastlines, today's day and night, airport lights, your route, and aircraft flying near your departure city right now.

There are no dependencies. Every line of logic, animation and styling is in this folder.

## Run it

You need [Node.js](https://nodejs.org) 18.17 or newer. There is nothing to install.

1. Get a free SerpApi key. Sign up at [serpapi.com](https://serpapi.com) and copy the API key from your dashboard. The free plan includes 250 searches a month.
2. Copy `.env.example` to `.env`:
   - Windows PowerShell: `Copy-Item .env.example .env`
   - macOS or Linux: `cp .env.example .env`
3. Open `.env` and paste your key after `SERPAPI_KEY=`.
4. Start the server with `npm start` and open http://localhost:8080.

Without a key the site runs on sample fares. Every screen says so, and sample prices are not real.

Run the tests with `npm test`. They check the seller rules, search validation, sample fares and the server's security headers. They make no request outside your computer.

## Settings

All settings live in `.env`.

| Setting | Default | What it does |
| --- | --- | --- |
| `SERPAPI_KEY` | empty | Your SerpApi key. Empty means sample fares |
| `FARE_SOURCE` | empty | `sample` forces sample fares even with a key |
| `DEEP_SEARCH` | `true` | `true` matches the Google Flights website exactly but takes 10 to 20 seconds. `false` is faster and may show a few fewer flights |
| `SERPAPI_GL`, `SERPAPI_HL` | `in`, `en` | The market and language fares are priced for |
| `SEARCH_LIMIT_PER_HOUR` | `45` | A shared cap on live searches per hour, so one busy hour can't use up your month |
| `PORT` | `8080` | The local port. `node server.js --port=3000` works too |

How far the free plan goes: a one-way trip uses 2 SerpApi searches (results, then booking options) and a round trip uses 3 (adding return flights). Results are kept for 20 minutes and booking options for 10, so repeating a search within that time uses none. So 250 searches cover roughly 80 to 125 full searches a month.

## Put it online

**GitHub Pages: a demo with sample fares.** GitHub Pages only serves files, so it can't run the server that fetches live fares, relays live aircraft and passes airline logos through. On every push to `main`, the workflow in `.github/workflows/pages.yml` runs the tests and publishes a files-only copy built by `npm run build:pages`. That copy runs the sample-fare engine in the visitor's browser, contacts no other website, and says on every screen with prices that they are samples. In the repository's Settings, then Pages, the source must be "GitHub Actions".

For live fares, use Vercel's free plan or any host that runs Node.

**Vercel: live fares**

1. Put this folder in a GitHub repository, or run `npx vercel` from inside it.
2. In Vercel, create a project from it. Choose the framework preset "Other" and leave the build command empty. `vercel.json` already serves `public/`, runs `api/` as functions and sets the security headers.
3. Under Settings, then Environment Variables, add `SERPAPI_KEY`, then redeploy.

On Vercel the 20-minute cache and the hourly cap live in each function instance's memory, so they are best effort there.

**Any Node host**: run `node server.js` with `SERPAPI_KEY` set in the environment.

## Privacy, and its limits

What the code does:

- **Your IP address.** Fares, airline logos and live aircraft are all fetched by the server. SerpApi, Google and the aircraft feed see the server, never you. The server never reads, logs or stores IP addresses, and its rate limit is shared by everyone rather than kept per person.
- **Repeat searches.** Nothing about you is sent with a search, so the fare source can't tell your second search from anyone else's first. Fares still change between searches because airlines sell seats in price steps: when the cheapest step sells out, the next one shows. No site can stop that.
- **Your browser.** No cookies, `localStorage` or analytics. A Content-Security-Policy stops the page from contacting any other company. The privacy counter in the top bar shows what it measured, live.
- **Booking links.** Google's click-tracking link is opened by the server, never by your browser. You are sent on to the page it leads to only when that page is on the seller's own website. Otherwise, or when the link can't be resolved, you go to the seller's home page. Sellers outside the airline and agency list are never linked at all. Pages open with no referrer, so the seller doesn't learn you came from here.

What no website can hide:

- When you open an airline or agency site to book, that company sees your visit like any other website, your IP address included.
- Your hosting provider carries your connection and may keep standard access logs. FlightFinder's code doesn't read them.
- SerpApi sees the searches the server makes, meaning routes, dates and passenger counts, but not who asked.

## Where the data comes from

| What | Source | Licence |
| --- | --- | --- |
| Fares, price insight, booking options | [Google Flights via SerpApi](https://serpapi.com/google-flights-api) | SerpApi terms |
| Live aircraft | [adsb.lol](https://adsb.lol) | ODbL |
| Airports and cities | [OurAirports](https://ourairports.com/data/) | Public domain |
| Coastlines for the globe | [Natural Earth](https://www.naturalearthdata.com/) | Public domain |
| Type | [Geist and Geist Mono](https://vercel.com/font) | SIL Open Font License 1.1 |
| Icons | [Lucide](https://lucide.dev) | ISC |

Prices are what Google Flights shows at that moment. The seller sets the final price when you book.

## Project layout

```
server.js          local server: static files and the API, no dependencies
api/               the same API as Vercel functions
lib/               fare source, seller rules, validation, sample fares, caching
public/            the site: index.html, assets/css, assets/js, fonts and data
scripts/           builds the GitHub Pages copy, rebuilds the airport and coastline data
test/run.mjs       npm test
.github/workflows/ publishes the GitHub Pages copy
```

To rebuild the airport and coastline data, download `airports.csv` from OurAirports and `ne_50m_land.geojson` from Natural Earth, then run:

```
node scripts/build-data.mjs path/to/airports.csv path/to/ne_50m_land.geojson public/assets/data
```
