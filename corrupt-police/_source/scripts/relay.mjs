/**
 * 개발할 때 쓰는 중계 서버. 인터넷에 있는 공용 중계 서버 대신 내 컴퓨터 안에서 메시지를 전한다.
 *
 *   npm run relay            ws://localhost:9001 에서 기다린다
 *   npm run relay 9001 9002  두 곳을 띄운다
 *
 * 그다음 주소에 ?relay=ws://localhost:9001 을 붙여 연다.
 */
import { Aedes } from 'aedes';
import { createServer } from 'node:http';
import { createWebSocketStream, WebSocketServer } from 'ws';

const ports = process.argv.slice(2).map(Number);
for (const port of ports.length ? ports : [9001]) {
  const aedes = await Aedes.createBroker();
  const http = createServer();
  const sockets = new WebSocketServer({ server: http, handleProtocols: (p) => (p.has('mqtt') ? 'mqtt' : false) });
  sockets.on('connection', (socket, request) => {
    const stream = createWebSocketStream(socket);
    stream.on('error', () => undefined);
    aedes.handle(stream, request);
  });
  http.listen(port, '127.0.0.1', () => console.log(`ws://localhost:${port}`));
}
