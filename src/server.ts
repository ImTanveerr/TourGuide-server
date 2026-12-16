import http from "http";
import app from "./app";
import { config } from "./app/config/env";

const server = http.createServer(app);

const PORT = config.port;

server.listen(PORT, () => {
   
  console.log(`🚀 TourGuide API listening on port ${PORT}`);
});
