
async function addBookmark() {
	let bookmarks = await getBookmarks()
	console.log(bookmarks)
	bookmarks[urlInput.value] = activeTab.title.innerText.split(/\s+[|–—\-·]\s+/)[0].trim()
	console.log(bookmarks)
	displayBookmarks(bookmarks)
	run(`global.bookmarks = ${JSON.stringify(bookmarks)}`)
	console.log(bookmarks)
}
function displayBookmarks(bookmarks) {
	let t = ""
	for (let [url, title] of Object.entries(bookmarks)) {
		t += `<a class="bookmark" onclick='parseUrlInput(${JSON.stringify(url)})'>${title}</a>`
	}
	document.getElementById("bookmarkedPages").innerHTML = t
}
async function checkForRemoveBookmark() {
	let bookmarks = await getBookmarks()
	if (bookmarks[urlInput.value]) {
		document.getElementById("bookmarkPage").innerText = "Remove Bookmark"
		document.getElementById("bookmarkPage").onclick = removeBookmark
	}
	else {
		document.getElementById("bookmarkPage").innerText = "Bookmark Page"
		document.getElementById("bookmarkPage").onclick = addBookmark
	}
}
async function removeBookmark() {
	let bookmarks = await getBookmarks()
	delete bookmarks[urlInput.value]
	displayBookmarks(bookmarks)
	run(`global.bookmarks = ${JSON.stringify(bookmarks)}`)
	checkForRemoveBookmark()
}