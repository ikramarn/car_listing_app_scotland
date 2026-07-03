import 'dotenv/config';
import { app } from './app';

const PORT = parseInt(process.env['PORT'] ?? '3003', 10);

app.listen(PORT, () => {
  console.log(`[media-service] Listening on port ${PORT}`);
});
