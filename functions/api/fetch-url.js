export async function onRequestPost(context) {
  try {
    const { url } = await context.request.json();

    if (!url) return json({ error: 'url required' }, 400);

    const jinaUrl = `https://r.jina.ai/${url}`;
    const res = await fetch(jinaUrl, {
      headers: { Accept: 'text/plain' },
    });

    if (!res.ok) throw new Error(`Jina returned ${res.status}`);

    const text = await res.text();
    return json({ text });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
