# Nano AI — FM Voice Agent Platform

Nano AI is a voice-based AI helpdesk platform specifically designed for **Facility Management (FM)**. It transforms how facility operations and customer support are handled by leveraging **ElevenLabs Conversational AI** and advanced **Agentic Reasoning** for autonomous task execution.

The platform delivers accurate, context-aware insights through a secure and scalable architecture, allowing for real-time voice interactions, ticket management, and autonomous database querying.

---

## Technology Stack

| Layer          | Technologies                                                |
| -------------- | ----------------------------------------------------------- |
| **Frontend**   | Next.js 16, React 19, Tailwind CSS 4, TypeScript            |
| **Backend**    | FastAPI, SQLAlchemy, Uvicorn, PostgreSQL                    |
| **Voice/AI**   | ElevenLabs (Voice Stream & Conversational Logic)            |
| **Database**   | PostgreSQL (Dynamic Facility Registry)                      |
| **Animations** | Framer Motion, Three.js (Interactive 3D UI)                 |

---

## Getting Started

Follow the steps below to set up and run the entire platform locally.

### 1. Prerequisites

- **Node.js**: 18.17 or later
- **Python**: 3.9 or later
- **PostgreSQL**: Running instance for data storage

### 2. Backend Setup

The backend handles the API logic, database operations, and ElevenLabs tool-calling webhooks.

```bash
# Navigate to backend directory
cd backend

# Create and activate virtual environment
python -m venv venv
# Windows:
.\venv\Scripts\activate
# Mac/Linux:
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Configure Environment Variables
# Create a .env file in the /backend folder (not /backend/app)

# Start the Backend Server
# Note: Navigate into the 'app' folder to ensure imports resolve correctly
cd app
uvicorn main:app --reload --port 8000
```

### 3. Frontend Setup

The frontend provides the interactive voice dashboard and agent management interface.

```bash
# Navigate to frontend directory
cd frontend

# Install dependencies
npm install

# Start the development server
npm run dev
```

Access the application at: [http://localhost:3000](http://localhost:3000)

## Architecture & Workflow

### Backend Services

The backend is structured into specialized modules to ensure modularity and performance:

*   **FastAPI Core**: Manages authentication, agent configurations, and session history.
*   **Webhook Engine**: Designed to handle real-time tool calls from ElevenLabs during live sessions.
*   **Knowledge Base**: Implements RAG (Retrieval-Augmented Generation) for grounded AI responses.

#### Core Webhook Endpoints
These are called by ElevenLabs as tool calls during live voice conversations:

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/webhook/get-customer` | `POST` | Retrieves customer profile and asset details. |
| `/webhook/create-ticket` | `POST` | Automatically generates a facility work order. |
| `/webhook/get-ticket-status` | `POST` | Checks real-time status of an existing work order. |
| `/webhook/chat` | `POST` | Bridge for extended reasoning and KB lookups. |

#### Management Endpoints
Used by the frontend to configure agents, manage history, and fetch metadata:

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/voices` | `GET` | Fetches available voices from ElevenLabs. |
| `/voices/models` | `GET` | Lists supported AI conversational models. |
| `/voices/languages` | `GET` | Retrieves supported languages and accents. |
| `/agents` | `GET/POST` | CRUD for managing FM Voice Agents. |
| `/conversations` | `GET` | Lists call history and session transcripts. |
| `/conversations/save` | `POST` | Manually persists a session after a call ends. |
| `/knowledge-base` | `GET/POST` | Documentation management for RAG context. |

#### User & Authentication
Basic client-based identity management:

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/users/register` | `POST` | Registers a new client/user in the system. |
| `/users/login_verification` | `GET` | Verifies identity via username/client_id. |
| `/users/{user_id}` | `GET` | Retrieves detailed user profile metadata. |

#### API Documentation
Once the backend is running, access the interactive **Swagger UI** at:
*   [http://localhost:8000/docs](http://localhost:8000/docs)

---

### System Workflow Pipeline

1.  **Voice Ingress**: User audio is captured via the frontend and streamed to ElevenLabs.
2.  **Reasoning**: The Conversational AI interprets intent and determines if a tool call (database query) is needed.
3.  **Data Extraction**: Our FastAPI backend executes secure SQL queries against PostgreSQL to fetch live operational data.
4.  **Response Synthesis**: The retrieved data is sent back to ElevenLabs, which generates a natural voice response.
5.  **UI Feedback**: The dashboard updates in real-time with conversation logs and status changes.

---

## Key Highlights

*   **Agentic Reasoning**: Autonomous task execution with real-time database access.
*   **Low Latency Voice**: Seamless, human-like conversations powered by ElevenLabs.
*   **Facility Management Tools**: Built-in support for work orders, asset tracking, and customer lookups.
*   **Modern Aesthetics**: Glassmorphic UI with interactive 3D visualizations using Three.js.
*   **Scalable Design**: Microservice-ready architecture with clean separation of concerns.

---

## Summary

Nano AI bridges the gap between complex operational datasets and intuitive user interaction. By automating routine support tasks through natural voice interactions, it empowers facility management teams to focus on critical maintenance while providing stakeholders with instant, 24/7 assistance.
