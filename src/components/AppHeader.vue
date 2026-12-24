<script setup lang="ts">
defineEmits<{ home: [] }>()
</script>

<template>
  <header class="sticky top-0 z-20 backdrop-blur-md bg-default/70 border-b border-default/60 pt-[env(safe-area-inset-top)]">
    <div class="max-w-3xl mx-auto px-4 h-14 flex items-center gap-2">
      <button type="button" class="flex items-center gap-2 font-semibold text-highlighted" @click="$emit('home')">
        <img src="/favicon.svg" alt="" class="size-7" />
        <span class="text-lg tracking-tight">Ezber</span>
      </button>
      <div class="ms-auto flex items-center gap-1">
        <UModal title="Nasıl çalışır?" :ui="{ body: 'space-y-4 text-sm text-toned' }">
          <UButton icon="i-lucide-circle-help" color="neutral" variant="ghost" aria-label="Nasıl çalışır?" />
          <template #body>
            <ol class="list-decimal ps-5 space-y-2">
              <li>Sureyi ve ayet aralığını seçip <b>Okumaya başla</b>'ya basın, mikrofon izni verin.</li>
              <li>Ezberden, normal hızınızda okuyun. Okudukça kelimeler açılır.</li>
              <li>
                Yanlış okunan kelime <span class="text-error font-medium">kırmızı</span>, atlanan kelime
                <span class="text-error underline decoration-wavy">dalgalı çizgili</span> görünür. Geçtiğiniz ama henüz
                kesinleşmemiş eksikler <span class="text-warning font-medium">sarı</span> yanar; geri dönüp okursanız kalkar.
                Motorun hata duyup kesinleştiremediği kelimeler "emin değil" diye işaretlenir ve puanı değiştirmez; onları
                kendiniz kontrol edin.
              </li>
              <li>
                <b>Telaffuz denetimi</b>ni açarsanız hareke, harf, şedde, med ve tecvid notları
                <span class="text-info font-medium">mavi</span> görünür; kelimeye dokununca açıklaması açılır. Bu notlar ezber
                puanını değiştirmez.
              </li>
              <li>Bitirince sonucu ve hataların listesini görürsünüz. Tekrar eden hatalar "Takıldığın yerler"de birikir.</li>
            </ol>
            <p>
              Tanıma, <ULink to="https://tilawa.dev" target="_blank" class="text-primary">Tilawa</ULink> açık kaynak motoruyla
              tamamen tarayıcınızda çalışır; sesiniz hiçbir sunucuya gönderilmez. Ses modeli (~47 MB) ilk açılışta indirilir ve
              tarayıcıda saklanır.
            </p>
            <p>
              Motor kelime atlama, yanlış kelime ve fazla kelimeyi denetler; telaffuz denetimi isteğe bağlıdır ve her hatayı
              yakalamaz. Gürültülü ortamda, çok hızlı okumada ya da çocuk sesinde yanılabilir; sonucu bir öğretmenin yerine değil,
              tekrar için yardımcı olarak kullanın.
            </p>
            <p class="text-dimmed">Kur'an metni: Tanzil Uthmani. Yazı tipi: Amiri Quran.</p>
          </template>
        </UModal>
        <UColorModeButton />
      </div>
    </div>
  </header>
</template>
