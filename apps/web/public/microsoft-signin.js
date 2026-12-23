// Microsoft brings the sign-in window back here. The answer goes to the page of the app that opened it.
const channel = new BroadcastChannel("tickleaf-microsoft-signin")
channel.postMessage(window.location.hash.slice(1))
channel.close()
window.history.replaceState(null, "", window.location.pathname)
window.close()
