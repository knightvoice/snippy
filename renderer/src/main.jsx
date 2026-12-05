import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import FillInForm from './FillInForm.jsx';
import SearchOverlay from './SearchOverlay.jsx';
import ClipboardHistory from './ClipboardHistory.jsx';
import './styles.css';

// The main window loads with no hash; the frameless popups load the same
// bundle with #fillin / #search and render just that view.
const view = (window.location.hash || '').replace('#', '');
const Root = view === 'fillin' ? FillInForm : view === 'search' ? SearchOverlay : view === 'clips' ? ClipboardHistory : App;

document.body.classList.add(view ? 'popup' : 'main');
createRoot(document.getElementById('root')).render(<Root />);
