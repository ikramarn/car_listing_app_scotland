import 'dotenv/config';
import { app } from './app';

const PORT = parseInt(process.env['PORT'] ?? '3002', 10);

app.listen(PORT, () => {
  console.log(`[listing-service] Listening on port ${PORT}`);
});
