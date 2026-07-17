import type { Component } from 'solid-js';
import ImageViewer from './components/ImageViewer';

const App: Component = () => {
  return (
    <div class="app">
      <header class="app-header">
        <h1>Image Viewer</h1>
      </header>
      <main class="app-main">
        <ImageViewer />
      </main>
    </div>
  );
};

export default App;
