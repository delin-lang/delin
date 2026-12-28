import "#website/app.css"
import { mount } from "svelte"
import SpecPage from "#website/components/SpecPage.svelte"

mount(SpecPage, { target: document.getElementById("app") })
