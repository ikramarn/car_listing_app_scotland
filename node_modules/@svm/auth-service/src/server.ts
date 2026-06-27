import 'dotenv/config';
import { app } from './app';

const PORT = parseInt(process.env['PORT'] ?? '3001', 10);

app.listen(PORT, () => {
  console.log(`[auth-service] Listening on port ${PORT}`);
});
