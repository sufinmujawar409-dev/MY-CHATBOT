import express from 'express';
import { fileURLToPath } from 'url';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { MongoClient, ObjectId } from 'mongodb';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = 3000;

app.use(express.json({ limit: '10mb' }));

// Initialize GoogleGenAI client securely on the server
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// MongoDB Connection with Fallback Store and TLS options
const MONGODB_URI = process.env.MONGODB_URI || "mongodb+srv://sufinmujawar409_db_user:Sufin123@cluster0.u2mq6cp.mongodb.net/";
let dbClient: MongoClient | null = null;
let isMongoConnected = false;

const memoryStore: { [userId: string]: any[] } = {};

async function connectMongo() {
  try {
    dbClient = new MongoClient(MONGODB_URI, {
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
      tls: true,
      tlsAllowInvalidCertificates: true,
    });
    await dbClient.connect();
    isMongoConnected = true;
    console.log("Connected successfully to MongoDB Atlas database: mobix");
  } catch (err) {
    isMongoConnected = false;
    console.warn("MongoDB connection warning: Using resilient in-memory storage fallback. Error:", err);
  }
}
connectMongo();

function getDb() {
  if (!isMongoConnected || !dbClient) {
    throw new Error("MongoDB not connected");
  }
  return dbClient.db("mobix");
}

const AVAILABLE_MODELS = [
  { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash Lite (Instant Mode)', description: 'Lightning-fast, direct answers for quick tasks' },
  { id: 'gemini-helium', name: 'Gemini Helium (Fast & Smart)', description: 'Balanced for general Q&A, coding, and writing' },
  { id: 'gemini-4-neon', name: 'Gemini 4 Neon (Advanced Reasoning)', description: 'Best for complex coding, mathematics, and logic' },
  { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon (Deep Reasoning)', description: 'Deep analysis and detailed problem solving' }
];

app.get('/api/models', (req, res) => {
  res.json({ models: AVAILABLE_MODELS });
});

// API: Get conversations for user
app.get('/api/conversations', async (req, res) => {
  try {
    const userId = req.query.userId as string;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    if (isMongoConnected) {
      try {
        const db = getDb();
        const conversations = await db.collection('conversations')
          .find({ userId })
          .sort({ updatedAt: -1 })
          .toArray();
        return res.json({ conversations });
      } catch (mongoErr) {
        console.warn('MongoDB read fallback triggered:', mongoErr);
      }
    }

    if (!memoryStore[userId]) {
      memoryStore[userId] = [{
        _id: 'mem-' + Date.now(),
        userId,
        title: 'New Conversation',
        messages: [],
        updatedAt: Date.now(),
        model: 'gemini-3.5-flash-lite'
      }];
    }
    res.json({ conversations: memoryStore[userId] });
  } catch (err: any) {
    console.error('Error fetching conversations:', err);
    res.status(500).json({ error: err.message || 'Failed to fetch conversations', conversations: [] });
  }
});

// API: Create new conversation
app.post('/api/conversations', async (req, res) => {
  try {
    const { userId, title = 'New Conversation', model = 'gemini-3.5-flash-lite' } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const newConv = {
      userId,
      title,
      messages: [],
      updatedAt: Date.now(),
      model
    };

    if (isMongoConnected) {
      try {
        const db = getDb();
        const result = await db.collection('conversations').insertOne(newConv);
        return res.json({ id: result.insertedId.toString(), _id: result.insertedId.toString(), ...newConv });
      } catch (mongoErr) {
        console.warn('MongoDB write fallback triggered:', mongoErr);
      }
    }

    if (!memoryStore[userId]) memoryStore[userId] = [];
    const memId = 'mem-' + Date.now();
    const storedConv = { _id: memId, id: memId, ...newConv };
    memoryStore[userId].unshift(storedConv);
    res.json(storedConv);
  } catch (err: any) {
    console.error('Error creating conversation:', err);
    res.status(500).json({ error: err.message || 'Failed to create conversation' });
  }
});

// API: Update conversation messages / title
app.put('/api/conversations/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { messages, title, userId } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const updateData: any = { updatedAt: Date.now() };
    if (messages !== undefined) updateData.messages = messages;
    if (title !== undefined) updateData.title = title;

    if (isMongoConnected) {
      try {
        const db = getDb();
        const result = await db.collection('conversations').updateOne(
          { _id: new ObjectId(id), userId },
          { $set: updateData }
        );
        if (result.matchedCount > 0) {
          return res.json({ success: true });
        }
      } catch (mongoErr) {
        console.warn('MongoDB update fallback triggered:', mongoErr);
      }
    }

    if (memoryStore[userId]) {
      const idx = memoryStore[userId].findIndex((c: any) => (c._id === id || c.id === id));
      if (idx !== -1) {
        memoryStore[userId][idx] = { ...memoryStore[userId][idx], ...updateData };
        return res.json({ success: true });
      }
    }

    res.json({ success: true });
  } catch (err: any) {
    console.error('Error updating conversation:', err);
    res.status(500).json({ error: err.message || 'Failed to update conversation' });
  }
});

// API: Delete conversation
app.delete('/api/conversations/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.query.userId as string;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    if (isMongoConnected) {
      try {
        const db = getDb();
        await db.collection('conversations').deleteOne({
          _id: new ObjectId(id),
          userId
        });
      } catch (mongoErr) {
        console.warn('MongoDB delete fallback triggered:', mongoErr);
      }
    }

    if (memoryStore[userId]) {
      memoryStore[userId] = memoryStore[userId].filter((c: any) => c._id !== id && c.id !== id);
    }

    res.json({ success: true });
  } catch (err: any) {
    console.error('Error deleting conversation:', err);
    res.status(500).json({ error: err.message || 'Failed to delete conversation' });
  }
});

// API: Chat endpoint using @google/genai interactions.create
app.post('/api/chat', async (req, res) => {
  try {
    const { message, history = [], model = 'gemini-3.5-flash-lite', systemInstruction } = req.body;

    if (!message && (!history || history.length === 0)) {
      return res.status(400).json({ error: 'Message is required' });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ 
        error: 'Gemini API key is not configured. Please check your Settings > Secrets panel.' 
      });
    }

    let input: any;
    if (history && history.length > 0) {
      const inputSteps: any[] = [];
      for (const h of history) {
        if (h.role === 'user') {
          inputSteps.push({
            type: 'user_input',
            content: [{ type: 'text', text: h.content }]
          });
        } else if (h.role === 'assistant') {
          inputSteps.push({
            type: 'model_output',
            content: [{ type: 'text', text: h.content }]
          });
        }
      }
      inputSteps.push({
        type: 'user_input',
        content: [{ type: 'text', text: message }]
      });
      input = inputSteps;
    } else {
      input = message;
    }

    const defaultSystemPrompt = systemInstruction || 
      "You are MOBIX, a fast, direct, and conversational AI assistant inspired by ChatGPT Instant mode. Provide clear, direct, and helpful answers immediately without unnecessary preamble, filler, or deep reasoning exposition.";

    const interaction = await ai.interactions.create({
      model: model,
      input: input,
      system_instruction: defaultSystemPrompt,
      generation_config: {
        thinking_level: "minimal",
      },
      store: false,
    });

    const replyText = interaction.output_text || "I couldn't generate a response. Please try again.";

    res.json({
      reply: replyText,
      modelUsed: model,
      interactionId: interaction.id
    });

  } catch (err: any) {
    console.error('Gemini API Error:', err);
    let errorMessage = err.message || 'An error occurred while communicating with Gemini API.';
    if (errorMessage.includes('API_KEY') || errorMessage.includes('PERMISSION_DENIED') || errorMessage.includes('403') || errorMessage.includes('400')) {
      errorMessage = 'Invalid or missing API key. Please check your Settings > Secrets panel in AI Studio.';
    } else if (errorMessage.includes('RESOURCE_EXHAUSTED') || errorMessage.includes('429')) {
      errorMessage = 'Rate limit exceeded or quota reached. Please try again shortly or check your billing plan.';
    }
    res.status(500).json({ error: errorMessage });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MOBIX AI Assistant server running at http://localhost:${PORT}`);
  });
}

startServer();
