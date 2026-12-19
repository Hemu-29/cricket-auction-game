import { createAuctionServer } from './app';

const PORT = Number(process.env.PORT ?? 4000);
const bundle = createAuctionServer();

bundle.httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Cricket Auction server listening on http://0.0.0.0:${PORT}`);
});
