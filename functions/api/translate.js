export async function onRequestPost(context) {
  try {
    const { segments, from, to } = await context.request.json();

    if (!segments || !Array.isArray(segments) || segments.length === 0) {
      return json({ error: 'segments array required' }, 400);
    }

    const translated = await Promise.all(
      segments.map(async (text) => {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${from}&tl=${to}&dt=t&q=${encodeURIComponent(text)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Google Translate returned ${res.status}`);
        const data = await res.json();
        return data[0].map(item => item[0]).join('');
      })
    );

    return json({ translated });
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
