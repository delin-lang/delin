import "../app.css"
import { mount } from "svelte"
import PlaygroundPage from "../components/PlaygroundPage.svelte"

mount(PlaygroundPage, { target: document.getElementById("app") })
