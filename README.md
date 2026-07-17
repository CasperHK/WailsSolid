# WailsSolid
This project combines the power of **Go** for backend logic, **Solid.js** for a high-performance reactive UI, and **Rspack** (via Rsbuild) for lightning-fast frontend builds.

## Prerequisites

* [Go](https://go.dev/) (latest version)
* [Node.js](https://nodejs.org/) (v18+)
* [Wails CLI](https://wails.io/docs/gettingstarted/installation) installed

## Project Structure

* `/`: Root directory (Go backend code).
* `/frontend`: Frontend application (Solid.js + Rsbuild).
* `wails.json`: Project configuration for Wails.

## Getting Started

### 1. Initialize the project

```bash
wails init -n my-solid-app -t vanilla
cd my-solid-app

```

### 2. Set up the frontend

Navigate to the frontend folder, remove the default template, and initialize Rsbuild with Solid:

```bash
cd frontend
rm -rf *
npm create rsbuild@latest .
# Follow prompts: Select 'Solid' framework, 'TypeScript' (recommended)

```

### 3. Build Configuration

Ensure your `wails.json` points to the correct build output. Rsbuild defaults to a `dist` folder:

```json
{
  "name": "my-solid-app",
  "frontend": {
    "install": "npm install",
    "build": "npm run build",
    "dev": "npm run dev"
  }
}

```

## Developing

* **Run in development mode:**
```bash
wails dev

```


This launches the Wails application and starts the Rsbuild dev server, providing hot-reloading for your Solid.js components.
* **Build for production:**
```bash
wails build

```


This generates a single native executable with your optimized production assets bundled inside.

## Interoperability

You can call your Go methods from your Solid.js frontend using the generated `window.go` bridge.

**Example (Go):**

```go
// app.go
func (a *App) Greet(name string) string {
    return fmt.Sprintf("Hello %s!", name)
}

```

**Example (Solid.js):**

```jsx
// src/App.jsx
const greet = async () => {
    const result = await window.go.main.App.Greet("Solid");
    console.log(result);
};

```

---

*Built with [Wails](https://wails.io/docs/introduction), [Solid.js](https://www.solidjs.com/), and [Rspack](https://www.rspack.dev/).*

