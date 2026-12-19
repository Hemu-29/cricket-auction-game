import { createAuctionServer } from './app';

const PORT = Number(process.env.PORT ?? 4000);
const bundle = createAuctionServer();

bundle.httpServer.listen(PORT, () => {
  console.log(`Cricket Auction authoritative server listening on http://localhost:${PORT}`);
});
