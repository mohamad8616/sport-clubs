import type { Lang } from "./api";

export interface HelpSection {
  title: string;
  paragraphs?: string[];
  items?: string[];
}

/** The text of the Help tab. Edit this file to change the instructions. */
export const HELP: Record<Lang, HelpSection[]> = {
  en: [
    {
      title: "1. First start",
      paragraphs: [
        "On the first start, choose the language, then the club type (gym or martial arts), the club name, and the owner account. Use a username of 3 to 32 letters, numbers or underscores, and a password of at least 8 characters. Type the password twice; the two entries must match.",
        "Keep the owner's username and password in a safe place. They are the only way into the club.",
      ],
    },
    {
      title: "2. Signing in and several clubs",
      paragraphs: [
        "On the login screen, choose the club from the dropdown, then enter your username and password. After five wrong passwords the account is locked for one minute; each further mistake doubles the wait, up to fifteen minutes. A correct password clears the count.",
        "Press \"Create new account\" to start a separate club. Its data never mixes with the other clubs.",
      ],
    },
    {
      title: "3. Moving around",
      items: [
        "The sidebar on the right (in Persian) or left (in English) opens each part of the program.",
        "The full-screen button in the sidebar switches between full screen and a normal window. F11 does the same.",
        "Settings lets you change the theme, the language, the club name and the prices.",
      ],
    },
    {
      title: "4. Members",
      paragraphs: [
        "Press \"Add member\". Only the first name is required. The last name is optional. Tick \"Guest\" for a visitor who does not need a subscription.",
        "For a regular member you can also record a subscription at the same time: choose the plan (public classes, half-VIP or VIP) and the number of months. The total price is shown before you save. In martial arts clubs the manager can also choose the member's class.",
        "Use \"Details\" to see the payment status, add a subscription, change the class or view the subscription history. Use \"Deactivate\" for a member who has left; the member's data is kept.",
      ],
    },
    {
      title: "5. Payment colours",
      items: [
        "Green (Paid): more than 7 days remain.",
        "Orange (Ending soon): 7 days or less remain.",
        "Red (Not subscribed): no active subscription, or it has expired.",
        "Blue (Guest): a guest, who has no subscription.",
      ],
    },
    {
      title: "6. Subscriptions",
      paragraphs: [
        "A subscription lasts a number of Jalali months. If the member still has time left, the new subscription starts when the current one ends, so no days are lost.",
        "Only the manager can void a subscription, and only the most recent one. A voided subscription no longer counts as paid or as income, but stays in the history.",
      ],
    },
    {
      title: "7. Check-in",
      paragraphs: [
        "Use \"Check-in\" when a member arrives. Each member can be checked in once per day. The check-in list shows today's arrivals.",
      ],
    },
    {
      title: "8. Classes (martial arts clubs)",
      items: [
        "Create a class with its name, the days it runs, and a start and end time. Times can be set to any minute.",
        "\"Current class\" shows the class running now, or the next one today, with its members and their payment colours. It refreshes every 30 seconds.",
        "Inactive members stay in a class and are shown dimmed. \"checked in\" next to a name means the member has arrived today.",
        "Deleting a class does not delete its members; they are simply removed from the class.",
      ],
    },
    {
      title: "9. Other income",
      paragraphs: [
        "In Accounting, record payments that are not subscriptions: private classes, tips and other services. Choose a service to use its price, or choose \"Other\" and enter an amount. The price of each service is set by the manager in Settings → Services and prices.",
        "Changing a price later does not change income that was already recorded.",
      ],
    },
    {
      title: "10. Accounting (manager)",
      paragraphs: [
        "Choose a month and year in the Jalali calendar. The report shows income from subscriptions and other services, expenses by category, and the net profit. Add expenses such as rent, salaries, equipment and utilities.",
      ],
    },
    {
      title: "11. Staff accounts (manager)",
      paragraphs: [
        "The owner and managers can create receptionist accounts. A receptionist can register members, record check-ins and sell subscriptions, but cannot see accounting or change prices.",
      ],
    },
    {
      title: "12. Backup and restore (manager)",
      paragraphs: [
        "In Settings, \"Create backup\" saves all the data of the open club into one file. Keep the file on a USB drive or another disk, not only on this computer.",
        "\"Restore from backup\" replaces the current data of the open club with the backup. Before it does, the current data is copied automatically into the app folder. After a restore, sign in again.",
      ],
    },
    {
      title: "13. Problems",
      items: [
        "The app does not open: restart the computer and try again. If it still fails, send the message shown to the developer (see About).",
        "A name or price looks wrong: check the member's details, or Settings → Services and prices.",
        "Forgotten password: there is no reset. A manager can create a new receptionist or owner account only from inside the club. Keep a backup so the club can be restored.",
      ],
    },
  ],
  fa: [
    {
      title: "۱. اولین اجرا",
      paragraphs: [
        "در اولین اجرا زبان، سپس نوع باشگاه (بدنسازی یا رزمی)، نام باشگاه و حساب مدیر را انتخاب کنید. نام کاربری باید ۳ تا ۳۲ نویسه از حروف انگلیسی، عدد یا خط زیر باشد و رمز عبور حداقل ۸ نویسه. رمز را دو بار وارد کنید؛ هر دو باید یکسان باشند.",
        "نام کاربری و رمز مدیر را در جای امن نگه دارید. این تنها راه ورود به باشگاه است.",
      ],
    },
    {
      title: "۲. ورود و چند باشگاه",
      paragraphs: [
        "در صفحه ورود، باشگاه را از فهرست انتخاب کنید، سپس نام کاربری و رمز را وارد کنید. پس از پنج بار رمز اشتباه، حساب یک دقیقه قفل می‌شود؛ هر اشتباه بعدی مدت انتظار را دو برابر می‌کند، تا حداکثر پانزده دقیقه. ورود درست، شمارش را پاک می‌کند.",
        "برای راه‌اندازی یک باشگاه جداگانه، «ساخت حساب جدید» را بزنید. اطلاعات آن هرگز با باشگاه‌های دیگر مخلوط نمی‌شود.",
      ],
    },
    {
      title: "۳. جابه‌جایی در برنامه",
      items: [
        "منوی کناری (در سمت راست) هر بخش برنامه را باز می‌کند.",
        "دکمه تمام صفحه در منوی کناری بین تمام صفحه و حالت پنجره جابه‌جا می‌کند. کلید F11 همین کار را می‌کند.",
        "در «تنظیمات» می‌توانید پوسته رنگی، زبان، نام باشگاه و قیمت‌ها را تغییر دهید.",
      ],
    },
    {
      title: "۴. اعضا",
      paragraphs: [
        "روی «افزودن عضو» بزنید. فقط نام الزامی است و نام خانوادگی اختیاری است. برای مهمانی که اشتراک ماهانه ندارد، گزینه «مهمان» را فعال کنید.",
        "برای عضو عادی می‌توانید همان لحظه اشتراک هم ثبت کنید: طرح (کلاس‌های عمومی، نیمه VIP یا VIP) و تعداد ماه را انتخاب کنید. مبلغ کل پیش از ذخیره نمایش داده می‌شود. در باشگاه‌های رزمی، مدیر می‌تواند کلاس عضو را هم انتخاب کند.",
        "با «جزئیات» وضعیت پرداخت را ببینید، اشتراک جدید ثبت کنید، کلاس را تغییر دهید یا سابقه اشتراک‌ها را ببینید. برای عضوی که رفته است «غیرفعال‌سازی» را بزنید؛ اطلاعات او حفظ می‌شود.",
      ],
    },
    {
      title: "۵. رنگ وضعیت پرداخت",
      items: [
        "سبز (پرداخت شده): بیش از ۷ روز باقی مانده است.",
        "نارنجی (رو به پایان): ۷ روز یا کمتر باقی مانده است.",
        "قرمز (بدون اشتراک): اشتراک فعالی ندارد یا منقضی شده است.",
        "آبی (مهمان): عضو مهمان است و اشتراک ندارد.",
      ],
    },
    {
      title: "۶. اشتراک‌ها",
      paragraphs: [
        "اشتراک به تعداد ماه شمسی است. اگر عضو هنوز زمان دارد، اشتراک جدید از پایان اشتراک فعلی شروع می‌شود تا روزی از دست نرود.",
        "فقط مدیر می‌تواند یک اشتراک را باطل کند، و فقط آخرین اشتراک را. اشتراک باطل‌شده دیگر پرداخت‌شده یا درآمد حساب نمی‌شود، ولی در سابقه می‌ماند.",
      ],
    },
    {
      title: "۷. ثبت حضور",
      paragraphs: [
        "وقتی عضو می‌آید از «ثبت حضور» استفاده کنید. هر عضو در هر روز یک بار ثبت حضور می‌شود. فهرست ثبت حضور، حضورهای امروز را نشان می‌دهد.",
      ],
    },
    {
      title: "۸. کلاس‌ها (باشگاه رزمی)",
      items: [
        "کلاس را با نام، روزهای برگزاری و ساعت شروع و پایان بسازید. ساعت را می‌توانید به هر دقیقه تنظیم کنید.",
        "«کلاس فعلی» کلاسی را نشان می‌دهد که الان برگزار می‌شود، یا کلاس بعدی امروز، همراه با اعضا و رنگ وضعیت پرداخت آن‌ها. هر ۳۰ ثانیه به‌روز می‌شود.",
        "اعضای غیرفعال در کلاس می‌مانند و کمرنگ نمایش داده می‌شوند. کنار نام «حاضر» یعنی عضو امروز آمده است.",
        "حذف یک کلاس، اعضای آن را حذف نمی‌کند؛ فقط از کلاس خارج می‌شوند.",
      ],
    },
    {
      title: "۹. سایر درآمدها",
      paragraphs: [
        "در حسابداری، پرداخت‌هایی را که اشتراک نیستند ثبت کنید: کلاس خصوصی، انعام و سایر خدمات. یک خدمت را انتخاب کنید تا قیمتش استفاده شود، یا «سایر» را انتخاب کرده و مبلغ را وارد کنید. قیمت هر خدمت را مدیر در تنظیمات → خدمات و قیمت‌ها تعیین می‌کند.",
        "تغییر قیمت بعداً، درآمدی را که قبلاً ثبت شده تغییر نمی‌دهد.",
      ],
    },
    {
      title: "۱۰. حسابداری (مدیر)",
      paragraphs: [
        "ماه و سال شمسی را انتخاب کنید. گزارش، درآمد اشتراک‌ها و سایر خدمات، هزینه‌ها به تفکیک دسته و سود خالص را نشان می‌دهد. هزینه‌هایی مثل اجاره، حقوق، تجهیزات و قبوض را ثبت کنید.",
      ],
    },
    {
      title: "۱۱. حساب‌های کارکنان (مدیر)",
      paragraphs: [
        "مالک و مدیران می‌توانند حساب پذیرش بسازند. پذیرش می‌تواند عضو ثبت کند، حضور ثبت کند و اشتراک بفروشد، اما حسابداری را نمی‌بیند و قیمت‌ها را تغییر نمی‌دهد.",
      ],
    },
    {
      title: "۱۲. پشتیبان‌گیری و بازیابی (مدیر)",
      paragraphs: [
        "در تنظیمات، «ساخت نسخه پشتیبان» همه اطلاعات باشگاه باز را در یک فایل ذخیره می‌کند. فایل را روی فلش یا دیسک دیگری نگه دارید، نه فقط روی همین کامپیوتر.",
        "«بازیابی از نسخه پشتیبان» اطلاعات فعلی باشگاه باز را با نسخه پشتیبان جایگزین می‌کند. پیش از آن، اطلاعات فعلی به‌طور خودکار در پوشه برنامه کپی می‌شود. پس از بازیابی دوباره وارد شوید.",
      ],
    },
    {
      title: "۱۳. مشکلات",
      items: [
        "برنامه باز نمی‌شود: کامپیوتر را دوباره راه‌اندازی کنید. اگر باز هم خطا داد، پیام نمایش‌داده‌شده را برای سازنده بفرستید (در بخش «درباره سازنده»).",
        "نام یا قیمتی اشتباه است: جزئیات عضو، یا تنظیمات → خدمات و قیمت‌ها را بررسی کنید.",
        "رمز عبور را فراموش کرده‌اید: بازیابی رمز وجود ندارد. نسخه پشتیبان نگه دارید تا باشگاه بازیابی شود.",
      ],
    },
  ],
};
