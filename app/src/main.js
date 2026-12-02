import { mount } from 'svelte';
import App from './App.svelte';
import './styles.css';
import { applyTheme, readTheme } from './lib/theme-store.js';

applyTheme(readTheme());

mount(App, { target: document.getElementById('app') });
