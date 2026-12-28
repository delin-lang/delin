import "#website/app.css"
import { mount } from "svelte"
import PlaygroundPage from "#website/components/PlaygroundPage.svelte"

mount(PlaygroundPage, { target: document.getElementById("app") })
