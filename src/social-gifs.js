'use strict';
// Original pixel-art animations used when the anime source is unavailable.
const gifs={
hug:'R0lGODlhMAAcAIIAABkXKLel///FiP9pm0w/cAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQIDwAAACwAAAAAMAAcAAAIygABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsSJFARgFSMyocSJHjg4/ZowoEiTBAQBQDiw58iFLjCcHyFQJ4GXHhjZhCpwpU2DOmwt/xqQpFGfOgjRrHjVaUqlCmC9dNgWKUCPIliGxOg0K1GRDAgRYglUYIADLsl/BguWoduzBsnA5wkW7sK3du24Hzt27lyHev3b5CobrF3BbgYMDqB1c2HBiAHcZ18X7mOBeApIV/r2MMHHfyZHtdvZMuDFgsqQfGmbo2aLr17AVBgQAIfkECA4AAAAsAAAAADAAHACCGRcot6X//8WI/2mbTD9wAAAAAAAAAAAACMgAAQgcSLCgwYMIEypcyLChw4cQI0qcSLGiRQACMgooOABAx4EaN14UGDKkwAEoUWIsmfEiS5MpUb7UaHFmS48qbYqcqPNmx547IwIlOJRnT6JHjb5ciXTlUoozMRrcaJJmRZMgg5IMinUiAQIzvxIMEGAmWa9fv4ZMKxYA2bch356NyLauXbdy88qVaLdvWr2AA/D1y1bvX8CDCQMujJhuX70C8xIInLju27SRA+etXLhuZs1v0RImMBa0YIqjDYIeybq164IBAQAh+QQIFAAAACwAAAAAMAAcAIIZFyi3pf//xYj/aZtMP3AAAAAAAAAAAAAIwwABCBxIsKDBgwgTKlzIsKHDhxAjOhwAgKLEiwYHaNSIEaKAjwIGbuQIAGTIjgZNmhS4saTKjygHvlxZ0eXMkyhvwpSpM6ZOkAJ/7sQo9GTRnEKDJu3YcyfMnkhfliQYciVQn1eVUsVpk+tFAgRughUYIMDNsh3BqjWpFmzZtybfov3atm5duXjlYrTLl0DevwH29lWLl/BfwX3ztgWM+K5cv48Z07X71jBgvZPvOr78Nu3gsQA4z/XclyDnmKhTq1YYEAAh+QQIJAAAACwAAAAAMAAcAIIZFyi3pf//xYj/aZtMP3AAAAAAAAAAAAAIwgABCBxIsKDBgwgTKlzIsKHDhxAjSpxIseAAABcrPhTAUcDAASBBCuzoUWNBkiQxhhyAsqPJkS1dhozp0iRNjgIv3ixZcSdOAD55TgwKc6dGokB9HqWZFGbSmDahCvWYsubSn04HYn0qdCIBAjS/CgwQgCbZil/Tkkz7laxbkm7PemVLl27cu3Ep1t1LAK/fAHr5pr072G9gvnjZ/j1sN25fx4vn1nVb+G9eyXYbW3aLVrBYAJvlduZLcPPL06hTGwwIADs=',
kiss:'R0lGODlhMAAcAIEAABkXKLel///FiP9pmyH/C05FVFNDQVBFMi4wAwEAAAAh+QQIEgAAACwAAAAAMAAcAAAIpwABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaJFhAMGZrwocYBHAB43cnQYsuTHkQQDqFRZ0ORJAAJixrS4smbLkgNl6qRYs+dNkTqDSuxJtGXOoEIf2lwJwKbBnTJhRnVItOpBpFiVVvX5FGvShkx9Mu0qQGrUqWBZNlU7tuDUtzO1ql07l2xZgTsjbg2w0OvdoUUZZq3IteFXlIgTK17MuLHjx5AjFwwIACH5BAgSAAAALAAAAAAwABwAgRkXKLel///FiP9pmwioAAEIHEiwoMGDCBMqXMiwocOHECMyHDCQosSLBAdoBKDRIkaJHUNu/AhSpEeSEUWiZBigZcuMIwcKmDlzJQCXODMWpMkTJc6fCHkK/fizqEGhSC/mdHmTqUyaAKD2jFi0KkGkWCVWNfoU61SITIE6FSi1J1SqL5sGEDg2ak23Asi+RZtW7dqdZ+HGxbj17lGvPrkGTboS6MKhNhMrXsy4sePHkCNLlhgQACH5BAgjAAAALAAAAAAwABwAgRkXKLel///FiP9pmwigAAEIHEiwoMGDCBMqXDhwQEOGECM2HOCQokOJGBFa3Egxo8eCHDt+HCmQI8mTACyiRHlxZcQAMGEmFECTpsuBMXMerMnzZs6fBXkKXfmz6EChSE/qjAlAZ8+aAHqOLEo1KtKkU6kCvYr1I1OgTKEOhZo1gECmTWWSXWuTpM6zaK22lSuAqNagXH0aNXj1Jty4fKX6HUy4sOHDiBMrXnw4IAA7',
slap:'R0lGODlhMAAcAIIAABkXKLel///FiP/////SSQAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQIEgAAACwAAAAAMAAcAAAIoAABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatwIMYBHjw8FiBRp8aPJhiNTUjTJ8iCBgSljSmRJs+BLgTFzdvwIgOfJgTdVjgSg0iFNmgOSDrhJNKdOo0dNKk0K06lMqAF6nvQ4dUBVAU2HDsUqkKfWrl9xkgy7E2TZj2i/glW7tm1NhVbnzry70GnJnyiLchxMuLDhw4gTK15sMSAAIfkECBIAAAAsAAAAADAAHACCGRcot6X//8WI/////9JJAAAAAAAAAAAACJsAAQgcSLCgwYMIEypcyLChw4cQI0qcSLGixYsYM2rcODGAR48MBYgUmfGjSYUjU140yfIggZQwK7KcWfAlzJgST34EcHKgTQEARgYVGnHmzAFIB/y8qbKoUZNJkTK9mRNkS49RBwiNSRTiTp4gwWYlSpZk1bBgsUYdapYtUIpPAyCc+lYmzYRMS/ZE2ZSj37+AAwseTLiwYYsBAQAh+QQIIwAAACwAAAAAMAAcAIIZFyi3pf//xYj/////0kkAAAAAAAAAAAAIlwABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatxoMYBHjwkFiBTJ8aPJgyNTajTJsqBIAilJXmRJc+DLmCM7fgSw8+RIAgByqqRIk+aAowNg4sxJtKhJpEeXMp3Y86RHqAOCqpwqcSdPkF+xCmTKtavXr1ehytS6tqLTAC6lrqxpcGnJkwhjctzLt6/fv4ADCx6MMSAAOw==',
kill:'R0lGODlhMAAcAIEAABkXKLel///FiP/SSSH/C05FVFNDQVBFMi4wAwEAAAAh+QQIEgAAACwAAAAAMAAcAAAImAABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatwIMYBHjw8FiBRp8aPJhiNTUjTJcmHKlxJZykz4smbHjwBwnjSociQAlQ5lCj1Ys+hDoTMJDvhZFGZQkC1xChxAlakAqyR9Pg0gUCpOqksFah1L8qjUnB/B8tSKNaZQtQibXp34lqHRii0dOuXIt6/fv4ADCx5M2GJAACH5BAgSAAAALAAAAAAwABwAgRkXKLel///FiP/SSQiYAAEIHEiwoMGDCBMqXMiwocOHECNKnEixosWLGDNq3DgxgEePDAWIFJnxo0mFI1NeNMkSYcqXFVnKNPiyZsePAHCeHKhyJACVEWUKJVizqEShM3kOKAoUos6TOAUOmCrgZ0+SQUHm1Ipz6lKsPq1WPRp1q0evPMOKHXtTJtqCTNlSFDogoVGMLRfC5Mi3r9+/gAMLHkz4YkAAIfkECCMAAAAsAAAAADAAHACBGRcot6X//////9JJCI8AAQgcSLCgwYMIEypcyLChw4cQI0qcSLGixYsYM2rcaDGAR48JBYgUyfGjyYMjU2o0ybJgypcYWcoc+LJmx48AcJ4EMJInyZ4VZQoVWBNmUKEtfQoYUPRmgJwncfIcQLXp0adQseKkytSqU6xZA3AlajMj0rEEja6UOQClypI73QLlSLeu3bt48+rdy9diQAA7'
};
function attachment(verb){return Object.hasOwn(gifs,verb)?{attachment:Buffer.from(gifs[verb],'base64'),name:'timmy-'+verb+'.gif'}:null;}

const source = 'https://nekos.best';
const animeVerbs = new Set(['hug', 'kiss', 'slap']);
const maxGifBytes = 4 * 1024 * 1024;

async function readResponse(response, type, byteLimit) {
    const mime = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (!response.ok || mime !== type || Number(response.headers.get('content-length')) > byteLimit || !response.body) {
        await response.body?.cancel().catch(() => {});
        throw Error('Invalid anime response');
    }
    const reader = response.body.getReader(), chunks = [];
    let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.length;
            if (size > byteLimit) {
                await reader.cancel();
                throw Error('Anime response too large');
            }
            chunks.push(value);
        }
    } finally { reader.releaseLock(); }
    return Buffer.concat(chunks, size);
}

function gifUrl(verb, value) {
    if (typeof value !== 'string' || value.length > 150) throw Error('Invalid anime URL');
    const url = new URL(value);
    const path = new RegExp(`^/api/v2/${verb}/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\\.gif$`, 'i');
    if (url.origin !== source || url.username || url.password || url.search || url.hash || !path.test(url.pathname)) throw Error('Invalid anime URL');
    return url.href;
}

function createAnimeGifLoader({ fetchImpl = (...args) => fetch(...args), now = Date.now } = {}) {
    // A single entry per supported interaction also bounds memory across servers.
    const cache = new Map();
    async function load(verb) {
        const signal = AbortSignal.timeout(2500);
        const request = (url, accept) => fetchImpl(url, { signal, redirect: 'error', headers: { accept } });
        const metadata = await request(`${source}/api/v2/${verb}`, 'application/json');
        const data = await readResponse(metadata, 'application/json', 16384);
        const [entry = {}] = JSON.parse(data.toString('utf8')).results;
        const gif = await request(gifUrl(verb, entry.url), 'image/gif');
        const buffer = await readResponse(gif, 'image/gif', maxGifBytes);
        if (buffer.length < 14 || !/^GIF8[79]a$/.test(buffer.subarray(0, 6).toString('ascii')) || buffer.at(-1) !== 0x3b ||
            ![buffer.readUInt16LE(6), buffer.readUInt16LE(8)].every(dimension => dimension >= 1 && dimension <= 2048)) {
            throw Error('Invalid anime GIF');
        }
        const title = typeof entry.anime_name === 'string' ? entry.anime_name.replace(/\p{Cc}/gu, ' ').trim().slice(0, 100) : '';
        return { attachment: { name: `timmy-${verb}-anime.gif`, attachment: buffer }, credit: title ? `Nekos.best · ${title}` : 'Nekos.best' };
    }
    return async verb => {
        if (!animeVerbs.has(verb)) return null;
        const entry = cache.get(verb);
        if (entry?.pending) return entry.pending;
        if (entry && now() < entry.expires) return entry.gif;
        const remember = (gif, ttl) => { cache.set(verb, { gif, expires: now() + ttl }); return gif; };
        const pending = load(verb).then(gif => remember(gif, 5 * 60_000), () => remember(entry?.gif || null, 60_000));
        cache.set(verb, { pending });
        return pending;
    };
}

module.exports={attachment,animeGif:createAnimeGifLoader(),createAnimeGifLoader};
