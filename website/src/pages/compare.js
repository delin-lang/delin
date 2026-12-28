import "#website/app.css"
import { mount } from "svelte"
import ComparePage from "#website/components/ComparePage.svelte"

mount(ComparePage, { target: document.getElementById("app") })
