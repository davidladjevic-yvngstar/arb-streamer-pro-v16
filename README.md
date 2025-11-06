# Arb Streamer Pro v16 — Fast, Live-only, GitHub Pages + Cloudflare

**What’s new**
- 5s default refresh
- Only scans *live/open* markets
- Parallel fetch with `Promise.all()`
- No progress bar, clean status
- Layout: Left = Live Arbitrage (>=5%), Right = Close (<5%) + Raw Markets

## Deploy
1. Ensure your Cloudflare Worker is live at:
   `https://arb-proxy.davidladjevic.workers.dev/?url=`
2. Upload these files to a GitHub repo root and enable GitHub Pages.
3. Open your site, click **Start**.