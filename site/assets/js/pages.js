// Info pages: adds a Copy button under each code block. Without script the blocks are still selectable text.
(function () {
  var blocks = document.querySelectorAll('.code-block');
  blocks.forEach(function (block) {
    var pre = block.querySelector('pre');
    if (!pre || !navigator.clipboard) return;
    var bar = document.createElement('div');
    bar.className = 'code-block__bar';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'code-block__copy';
    btn.textContent = 'Copy';
    var status = document.createElement('span');
    status.className = 'code-block__status';
    status.setAttribute('role', 'status');
    var timer;
    btn.addEventListener('click', function () {
      navigator.clipboard.writeText(pre.textContent).then(function () {
        status.textContent = 'Copied.';
      }, function () {
        status.textContent = 'Could not copy. Select the text instead.';
      }).then(function () {
        clearTimeout(timer);
        timer = setTimeout(function () { status.textContent = ''; }, 3000);
      });
    });
    bar.appendChild(btn);
    bar.appendChild(status);
    block.appendChild(bar);
  });
})();
