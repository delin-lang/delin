import "#website/app.css"
import { mount } from "svelte"
import Manifesto from "#website/components/Manifesto.svelte"

mount(Manifesto, { target: document.getElementById("app") })
