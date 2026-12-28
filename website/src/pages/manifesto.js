import "../app.css"
import { mount } from "svelte"
import Manifesto from "../components/Manifesto.svelte"

mount(Manifesto, { target: document.getElementById("app") })
