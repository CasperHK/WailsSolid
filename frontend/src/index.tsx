import { render } from 'solid-js/web';
import h from 'solid-js/h';
import App from './App';
import './index.css';

declare global {
	interface Window {
		React?: {
			createElement: typeof h;
			Fragment: (props: { children?: unknown }) => unknown;
		};
	}
}

// Some Rsbuild/SWC combinations can emit React.createElement calls for TSX.
// Provide a minimal bridge to Solid's hyperscript factory so the app can boot.
if (!window.React) {
	window.React = {
		createElement: h,
		Fragment: (props) => props.children,
	};
}

render(() => <App />, document.getElementById('root')!);
